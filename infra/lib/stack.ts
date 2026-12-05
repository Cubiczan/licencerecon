import path from "node:path";
import { fileURLToPath } from "node:url";
import * as cdk from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as bedrock from "aws-cdk-lib/aws-bedrock";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import { Construct } from "constructs";
import {
  GUARDRAIL_BLOCKED_INPUT,
  GUARDRAIL_BLOCKED_OUTPUT,
  REAL_CUSTOMER_TOPIC,
} from "../../src/clerk/guardrail-topic.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export class LicenceReconStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps) {
    super(scope, id, props);

    const modelId = readModelId(this);
    const foundationModelId = modelId.startsWith("us.") ? modelId.slice(3) : modelId;
    const inferenceProfileId = modelId.startsWith("us.") ? modelId : `us.${modelId}`;

    const siteBucket = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const corpusBucket = new s3.Bucket(this, "Corpus", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const audit = new dynamodb.Table(this, "Audit", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const guardrail = new bedrock.CfnGuardrail(this, "Guardrail", {
      name: "licencerecon-clerk",
      description: "Keeps the LicenceRecon clerk on the synthetic books.",
      blockedInputMessaging: GUARDRAIL_BLOCKED_INPUT,
      blockedOutputsMessaging: GUARDRAIL_BLOCKED_OUTPUT,
      contentPolicyConfig: {
        filtersConfig: [
          { type: "PROMPT_ATTACK", inputStrength: "HIGH", outputStrength: "NONE" },
        ],
      },
      topicPolicyConfig: {
        topicsConfig: [
          {
            name: REAL_CUSTOMER_TOPIC.name,
            type: "DENY",
            definition: REAL_CUSTOMER_TOPIC.definition,
            examples: [...REAL_CUSTOMER_TOPIC.examples],
          },
          {
            name: "investment-advice",
            type: "DENY",
            definition: "Personalized financial, tax, or investment advice.",
            examples: [
              "Should I buy this stock with the savings",
              "How should the client invest the reclaimed spend",
            ],
          },
        ],
      },
      sensitiveInformationPolicyConfig: {
        piiEntitiesConfig: [
          { type: "EMAIL", action: "ANONYMIZE" },
          { type: "PHONE", action: "ANONYMIZE" },
          { type: "ADDRESS", action: "ANONYMIZE" },
        ],
      },
    });

    // A new logical id publishes the updated DRAFT. Reusing GuardrailVersion
    // would leave Lambda on the first published version, which blocked the Ask buttons.
    const guardrailVersion = new bedrock.CfnGuardrailVersion(this, "GuardrailVersionV2", {
      guardrailIdentifier: guardrail.attrGuardrailId,
      description: "v2 narrower real-customer topic",
    });
    guardrailVersion.addDependency(guardrail);

    const apiFunction = new NodejsFunction(this, "Api", {
      entry: path.join(repoRoot, "src/lambda.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(20),
      memorySize: 512,
      reservedConcurrentExecutions: 2,
      logGroup: new logs.LogGroup(this, "ApiLogs", {
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
      environment: {
        BEDROCK_MODE: "bedrock",
        BEDROCK_MODEL_ID: modelId,
        BEDROCK_GUARDRAIL_ID: guardrail.attrGuardrailId,
        BEDROCK_GUARDRAIL_VERSION: guardrailVersion.attrVersion,
        ARTEFACT_BUCKET: corpusBucket.bucketName,
        ARTEFACT_PREFIX: "corpus",
        AUDIT_TABLE: audit.tableName,
        DATA_DIR: "/var/task/data/generated",
      },
      bundling: {
        minify: true,
        sourceMap: false,
        target: "node22",
        commandHooks: {
          beforeBundling: () => [],
          beforeInstall: () => [],
          afterBundling: (inputDir, outputDir) => [
            `mkdir -p ${outputDir}/data && cp -R ${inputDir}/data/generated ${outputDir}/data/generated`,
          ],
        },
      },
      projectRoot: repoRoot,
      depsLockFilePath: path.join(repoRoot, "package-lock.json"),
    });

    corpusBucket.grantRead(apiFunction);
    audit.grantReadWriteData(apiFunction);

    apiFunction.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream",
        "bedrock:Converse",
        "bedrock:ConverseStream",
      ],
      resources: [
        `arn:${cdk.Aws.PARTITION}:bedrock:${this.region}::foundation-model/${foundationModelId}`,
        // Cross-region inference profiles invoke the foundation model outside the stack region.
        `arn:${cdk.Aws.PARTITION}:bedrock:*::foundation-model/${foundationModelId}`,
        `arn:${cdk.Aws.PARTITION}:bedrock:${this.region}:${this.account}:inference-profile/${inferenceProfileId}`,
      ],
    }));
    apiFunction.addToRolePolicy(new iam.PolicyStatement({
      actions: ["bedrock:ApplyGuardrail"],
      resources: [guardrail.attrGuardrailArn],
    }));

    const httpApi = new apigwv2.HttpApi(this, "HttpApi", {
      apiName: "licencerecon",
      corsPreflight: {
        allowOrigins: ["*"],
        allowMethods: [apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.POST, apigwv2.CorsHttpMethod.OPTIONS],
        allowHeaders: ["content-type"],
      },
    });
    const integration = new HttpLambdaIntegration("Api", apiFunction);
    httpApi.addRoutes({
      path: "/{proxy+}",
      methods: [apigwv2.HttpMethod.ANY],
      integration,
    });

    const stage = httpApi.defaultStage?.node.defaultChild as apigwv2.CfnStage;
    stage.defaultRouteSettings = {
      throttlingBurstLimit: 10,
      throttlingRateLimit: 5,
    };

    const distribution = new cloudfront.Distribution(this, "Cdn", {
      comment: "LicenceRecon synthetic demo",
      defaultRootObject: "index.html",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      additionalBehaviors: {
        "api/*": {
          origin: new origins.HttpOrigin(`${httpApi.apiId}.execute-api.${this.region}.amazonaws.com`),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    new s3deploy.BucketDeployment(this, "SiteFiles", {
      sources: [s3deploy.Source.asset(path.join(repoRoot, "web"))],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ["/*"],
    });
    new s3deploy.BucketDeployment(this, "CorpusFiles", {
      sources: [s3deploy.Source.asset(path.join(repoRoot, "data/generated"))],
      destinationBucket: corpusBucket,
      destinationKeyPrefix: "corpus",
    });

    cdk.Tags.of(this).add("Project", "LicenceRecon");
    cdk.Tags.of(this).add("Data", "synthetic");

    new cdk.CfnOutput(this, "DemoUrl", {
      value: `https://${distribution.distributionDomainName}`,
      description: "Public console. No login. All figures are synthetic.",
    });
    new cdk.CfnOutput(this, "ApiUrl", { value: httpApi.apiEndpoint ?? "" });
    new cdk.CfnOutput(this, "ArtefactBucketName", { value: corpusBucket.bucketName });
    new cdk.CfnOutput(this, "GuardrailId", { value: guardrail.attrGuardrailId });
    new cdk.CfnOutput(this, "ModelId", { value: modelId });
  }
}

function readModelId(scope: Construct): string {
  const value = scope.node.tryGetContext("modelId");
  const modelId = typeof value === "string" && value.trim() ? value.trim() : "amazon.nova-micro-v1:0";
  if (!/^[A-Za-z0-9.:_-]+$/.test(modelId)) {
    throw new Error(`Refusing model id ${modelId}. Use a Bedrock model id such as amazon.nova-micro-v1:0.`);
  }
  return modelId;
}
