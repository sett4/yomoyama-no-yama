import { JSDOM } from "jsdom"

export function parseHtml(html: string) {
  const document = JSDOM.fragment(html)
  function text(selector: string): string {
    return Array.from(
      document.querySelectorAll(selector),
      (node) => node.textContent
    ).join("")
  }
  return { document, text }
}
