import { JSDOM } from "jsdom"
import axios, { AxiosInstance } from "axios"
import UrlParse from "url-parse"

import { IndexScraper } from "."

export default class YahooIndexScraper implements IndexScraper {
  indexCssSelector =
    'a[href^="https://news.yahoo.co.jp/articles/"]'
  baseUrl: string
  origin: string
  axios: AxiosInstance

  constructor(baseUrl?: string) {
    if (baseUrl == null) {
      baseUrl = "https://follow.yahoo.co.jp/themes/0132518173d5c48d4428"
    }
    this.baseUrl = baseUrl
    this.origin = new UrlParse(baseUrl).origin
    this.axios = axios.create({
      headers: {
        "User-Agent":
          "mountain-incident-collector (please feel free to contact twitter.com/sett4 )",
      },
    })
  }
  async getArticleUrls(): Promise<string[]> {
    const { data } = await this.axios.get<string>(this.baseUrl)
    const document = JSDOM.fragment(data)
    const urls = new Set<string>()
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      this.indexCssSelector
    )) {
      urls.add(link.href)
    }
    return Array.from(urls)
  }
}
