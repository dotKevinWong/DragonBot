// How the settings page's message editor shows a stored message, and back. A message is stored with line
// breaks as the two characters \n and channel mentions as <#id>. Markdown links to a Discord channel are
// shown as a pill too, and stored exactly as written. No React import.

/** A channel, a channel link or a placeholder in the message editor. */
export const PILL_CLASS = "inline-flex items-center bg-dc-mention text-dc-mention-text rounded px-0.5 mx-px align-baseline font-medium cursor-default";

/** A Discord channel link as markdown, e.g. [#lounge](https://discord.com/channels/<guild>/<channel>). */
const CHANNEL_LINK_RE = /\[([^\]\n]{1,100})\]\((https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/\d{17,20}\/(\d{17,20}))\)/g;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The editor's HTML for a stored message. `channelName` gives a channel's name, or null for one DragonBot can't see. */
export function messageToHtml(raw: string, channelName: (id: string) => string | null): string {
  // Pull the channel links out first so escaping can't touch them
  const links: string[] = [];
  let text = raw.replace(CHANNEL_LINK_RE, (whole, linkLabel: string, _url: string, id: string) => {
    const name = channelName(id) ?? linkLabel.replace(/^#/, "");
    links.push(`<span contenteditable="false" data-raw="${escapeHtml(whole)}" title="Link to #${escapeHtml(name)}" class="${PILL_CLASS}">#${escapeHtml(name)}</span>`);
    return `\u0000${links.length - 1}\u0000`;
  });
  text = text.replace(/\\n/g, "\n");
  let html = escapeHtml(text);
  html = html.replace(/&lt;#(\d+)&gt;/g, (_, id: string) => {
    const name = channelName(id);
    const shown = name ? `#${escapeHtml(name)}` : "#unknown-channel";
    const title = name ? "" : ` title="Channel ${id} isn't visible to DragonBot"`;
    return `<span contenteditable="false" data-channel-id="${id}"${title} class="${PILL_CLASS}">${shown}</span>`;
  });
  html = html.replace(/\{(member|server)\}/g, `<span contenteditable="false" class="${PILL_CLASS}">{$1}</span>`);
  html = html.replace(/\u0000(\d+)\u0000/g, (_, i: string) => links[Number(i)] ?? "");
  return html.replace(/\n/g, "<br>");
}

/** The message to store for the editor's content. */
export function messageFromDom(el: HTMLElement): string {
  let result = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      result += node.textContent ?? "";
    } else if (node.nodeName === "BR") {
      result += "\\n";
    } else if (node.nodeName === "DIV" || node.nodeName === "P") {
      // Block elements from Enter key in some browsers
      if (result.length > 0 && !result.endsWith("\\n")) result += "\\n";
      result += messageFromDom(node as HTMLElement);
    } else if (node instanceof HTMLElement && node.dataset.channelId) {
      result += `<#${node.dataset.channelId}>`;
    } else if (node instanceof HTMLElement && node.dataset.raw) {
      result += node.dataset.raw;
    } else if (node instanceof HTMLElement && node.textContent?.match(/^\{(member|server)\}$/)) {
      result += node.textContent;
    } else {
      result += node.textContent ?? "";
    }
  }
  return result;
}
