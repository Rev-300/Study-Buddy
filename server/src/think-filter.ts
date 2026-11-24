// Removes Qwen "thinking" from streamed text so it never reaches the user.
// Main protection is upstream: thinking is switched off and reasoning_content is ignored (DECISIONS #26).
// This filter is the backup for models/servers that still put thinking in the normal text.
// No hold-back at the start of a reply: text streams immediately (DECISIONS #54). A "</think>"
// with no "<think>" only drops the text before it when that text hasn't been shown yet
// (e.g. it arrived in the same chunk, or in chat()); otherwise just the tag is dropped.

const OPEN = "<think>";
const CLOSE = "</think>";

export class ThinkFilter {
  private buf = "";
  private inThink = false;
  private emitted = false;
  private skipSpace = false;

  push(text: string): string {
    this.buf += text;
    let out = "";
    for (;;) {
      if (this.inThink) {
        const end = this.buf.indexOf(CLOSE);
        if (end === -1) {
          // Keep only a possible partial "</think>" so a long thought doesn't pile up in memory.
          this.buf = this.buf.slice(this.buf.length - partialTagLength(this.buf, CLOSE));
          return this.done(out);
        }
        this.buf = this.buf.slice(end + CLOSE.length);
        this.inThink = false;
        this.skipSpace = !this.emitted && !out; // trim only before the first visible text
        continue;
      }
      if (this.skipSpace) {
        this.buf = this.buf.replace(/^\s+/, "");
        if (!this.buf) return this.done(out);
        this.skipSpace = false;
      }
      const open = this.buf.indexOf(OPEN);
      const close = this.buf.indexOf(CLOSE);
      if (close !== -1 && (open === -1 || close < open)) {
        // A "</think>" with no "<think>": the opening tag was in the prompt.
        // Nothing shown yet → what came before was thinking, drop it. Otherwise just drop the tag.
        if (this.emitted || out) out += this.buf.slice(0, close);
        this.buf = this.buf.slice(close + CLOSE.length);
        this.skipSpace = !this.emitted && !out;
        continue;
      }
      if (open !== -1) {
        out += this.buf.slice(0, open);
        this.buf = this.buf.slice(open + OPEN.length);
        this.inThink = true;
        continue;
      }
      // Hold back a possible partial "<think>" or "</think>" at the end.
      const keep = Math.max(partialTagLength(this.buf, OPEN), partialTagLength(this.buf, CLOSE));
      out += this.buf.slice(0, this.buf.length - keep);
      this.buf = this.buf.slice(this.buf.length - keep);
      return this.done(out);
    }
  }

  flush(): string {
    let rest = this.inThink ? "" : this.buf;
    if (this.skipSpace) rest = rest.replace(/^\s+/, "");
    this.buf = "";
    return this.done(rest);
  }

  private done(out: string): string {
    if (out) this.emitted = true;
    return out;
  }
}

function partialTagLength(s: string, tag: string): number {
  for (let n = Math.min(tag.length - 1, s.length); n > 0; n--) {
    if (tag.startsWith(s.slice(-n))) return n;
  }
  return 0;
}
