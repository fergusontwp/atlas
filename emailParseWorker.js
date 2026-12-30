import PostalMime from "./vendor/postal-mime/postal-mime.js";
import { parseEmail } from "./emailParse.js";

// The email parser's worker (section 98): parseEmail without the HTML-to-text step (a worker has no DOMParser; the page
// does it, emailParse.finishParse). Message in: { id, text }; out: { id, ok, result } with the attachments' bytes
// transferred, or { id, ok: false, code, message }. Never logs: an email's text and names stay out of the console.
self.onmessage = async ({ data }) => {
  const id = data?.id;
  try {
    const result = await parseEmail(data?.text ?? "", { Parser: PostalMime, toText: false });
    const buffers = result.attachments.map((a) => a.bytes.buffer).filter((b, i, all) => b && all.indexOf(b) === i);
    self.postMessage({ id, ok: true, result }, buffers);
  } catch (err) {
    self.postMessage({ id, ok: false, code: err?.code ?? "EPARSE", message: err?.code === "EPARSE" ? err.message : "" });
  }
};
