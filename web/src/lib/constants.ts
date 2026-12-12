/** Name of the httpOnly session cookie set by the API. The browser can't read it, only send it. */
export const SESSION_COOKIE = "docchat_sid";
export const APP_NAME = "DocChat";
export const ACCEPTED_EXTENSIONS = [".pdf", ".docx", ".txt", ".md"] as const;
export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(",");
