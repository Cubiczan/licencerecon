const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

/** Escape text so it cannot become HTML when the result is assigned to innerHTML. */
export function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (character) => ESCAPES[character]);
}

/**
 * Render a small slice of markdown to HTML.
 * The input is escaped before any tag is added, so raw HTML stays text.
 */
export function renderMarkdown(source) {
  const text = String(source ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";
  return blocks(text).map(renderBlock).join("");
}

function blocks(text) {
  const lines = text.split("\n");
  const result = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    if (line.trim().startsWith("```")) {
      const collected = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        collected.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      result.push({ type: "code", text: collected.join("\n") });
      continue;
    }
    if (isListItem(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items = [];
      let look = index;
      while (look < lines.length && isListItem(lines[look]) && /^\s*\d+\.\s+/.test(lines[look]) === ordered) {
        items.push(lines[look].replace(/^\s*(?:[-*]|\d+\.)\s+/, ""));
        look += 1;
      }
      if (items.length >= 2) {
        result.push({ type: ordered ? "ol" : "ul", items });
        index = look;
        continue;
      }
    }
    if (/^#{1,3}\s+/.test(line)) {
      const level = line.match(/^#+/)[0].length;
      result.push({ type: "heading", level, text: line.replace(/^#{1,3}\s+/, "") });
      index += 1;
      continue;
    }
    const paragraph = [line];
    index += 1;
    while (index < lines.length && lines[index].trim() !== "" && !isListItem(lines[index]) && !lines[index].trim().startsWith("```") && !/^#{1,3}\s+/.test(lines[index])) {
      paragraph.push(lines[index]);
      index += 1;
    }
    result.push({ type: "p", text: paragraph.join("\n") });
  }
  return result;
}

function isListItem(line) {
  return /^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line);
}

function renderBlock(block) {
  if (block.type === "code") return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
  if (block.type === "ul" || block.type === "ol") {
    const items = block.items.map((item) => `<li>${renderInline(escapeHtml(item))}</li>`).join("");
    return `<${block.type}>${items}</${block.type}>`;
  }
  if (block.type === "heading") {
    const level = Math.min(block.level + 1, 4);
    return `<h${level}>${renderInline(escapeHtml(block.text))}</h${level}>`;
  }
  return `<p>${renderInline(escapeHtml(block.text)).replace(/\n/g, "<br>")}</p>`;
}

function renderInline(escaped) {
  let html = "";
  let index = 0;
  let strong = false;
  let emphasis = false;
  let code = false;
  while (index < escaped.length) {
    if (!code && escaped.startsWith("**", index)) {
      strong = !strong;
      html += strong ? "<strong>" : "</strong>";
      index += 2;
      continue;
    }
    if (!code && !strong && escaped.startsWith("__", index)) {
      strong = !strong;
      html += strong ? "<strong>" : "</strong>";
      index += 2;
      continue;
    }
    if (escaped[index] === "`") {
      code = !code;
      html += code ? "<code>" : "</code>";
      index += 1;
      continue;
    }
    if (!code && !strong && escaped[index] === "*" && isEmphasis(escaped, index, emphasis)) {
      emphasis = !emphasis;
      html += emphasis ? "<em>" : "</em>";
      index += 1;
      continue;
    }
    html += escaped[index];
    index += 1;
  }
  if (code) html += "</code>";
  if (strong) html += "</strong>";
  if (emphasis) html += "</em>";
  return html;
}

/** A multiplication sign has space around it. Emphasis must touch the word it wraps. */
function isEmphasis(text, index, open) {
  const previous = index === 0 ? "" : text[index - 1];
  const next = index + 1 >= text.length ? "" : text[index + 1];
  if (!open) return next !== "" && !/\s/.test(next);
  return previous !== "" && !/\s/.test(previous);
}
