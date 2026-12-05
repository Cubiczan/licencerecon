#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { LicenceReconStack } from "../lib/stack.js";

const app = new cdk.App();
const account = process.env.CDK_DEFAULT_ACCOUNT;
new LicenceReconStack(app, "LicenceRecon", {
  env: account ? { account, region: "us-east-1" } : { region: "us-east-1" },
  description: "LicenceRecon synthetic MSP FinOps clerk (Bedrock, Lambda, API Gateway, S3, DynamoDB, CloudFront).",
});
