/**
 * Document text is untrusted: it may contain text written to manipulate the model. Prompts put it
 * inside <source>/<document> tags and tell the model it is data. These helpers stop the text (or a
 * user-chosen title) from closing those tags early and smuggling in text that looks like ours.
 */
export function fenceBody(text: string): string {
  return text.replace(/<(\/?)(\s*)(sources?|documents?|system|instructions?)\b/gi, "‹$1$2$3");
}

export function fenceAttr(text: string): string {
  return text.replace(/["<>\n\r]/g, " ").slice(0, 200);
}
