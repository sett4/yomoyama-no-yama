import { ArticleScraper, asJst } from "./index"
import { AxiosInstance } from "axios"
import { IncidentArticle } from ".."
import * as moment from "moment-timezone"
import axios from "axios"
import { parseHtml } from "./html"
import { getLogger } from "../../../logger"

export class NhkLocalArticleScraper implements ArticleScraper {
  readonly source: string = "nhk-l"
  readonly sourceName: string = "NHK ローカル"

  readonly articleCssSelector: string = "div.content--detail-body"
  readonly axios: AxiosInstance

  readonly NOT_INCIDENT_REGEXP: RegExp =
    /(指名式|追悼|指定式|発隊式|開始式|祈願|訓練を|開設|会議|ワニ|政府|地震|ヨット|訓示|注意点|約束|観光|感謝状|思いやり|急増している|命名|激撮|設置|リニア|報告|出発式|社会貢献|閉所式|気がかり|結隊式|祈り|祈る|献花|追悼式|開幕|冥福|授業|遺族|慰霊)/

  constructor() {
    this.axios = axios.create({
      headers: {
        "User-Agent":
          "mountain-incident-collector (please feel free to contact twitter.com/sett4)",
      },
    })
  }

  canAccept(url: string): boolean {
    return (
      url.startsWith("https://www3.nhk.or.jp/lnews/") ||
      url.startsWith("https://www3.nhk.or.jp/shutoken-news/")
    )
  }

  async scrape(url: string): Promise<IncidentArticle[]> {
    getLogger().info(`updating ${url} , source ${this.source}`)
    const articles: IncidentArticle[] = await this.axios
      .get(url)
      .then((res) => {
        const { document, text } = parseHtml(res.data)
        return Array.from(document.querySelectorAll(this.articleCssSelector))
          .map((el) => {
            const tmpUpdatedDate: string = text("p.content--date")
            const subject: string = text("h1.content--title")
            const content: string = el.textContent ?? ""
            const author = "NHK"

            const matchedDate = tmpUpdatedDate.match(/\d\d?月\d\d?/)
            if (!matchedDate) {
              getLogger().error(
                `cannot parse ${tmpUpdatedDate} on scraping ${url}.`
              )
              return undefined
            }

            const matchedTime = tmpUpdatedDate.match(/\d\d?時\d\d?/)
            if (!matchedTime) {
              getLogger().error(
                `cannot parse ${tmpUpdatedDate} on scraping ${url}.`
              )
              return undefined
            }

            const now = moment.tz("Asia/Tokyo")
            const date = asJst(
              moment.tz(
                now.year() +
                  "-" +
                  matchedDate[0].replace("月", "-") +
                  " " +
                  matchedTime[0].replace("時", ":"),
                "YYYY-M-D HH:mm",
                "Asia/Tokyo"
              )
            )
            // published dateが2019-01-01で、dateが12/31となっていたばあい、2019-12-31となるので2018-12-31に戻す
            if (date.isAfter(now)) {
              date.subtract(1, "year")
            }
            const publishedDateStr: string = date.format()
            const dateStr = date.format()
            const article = new IncidentArticle(
              this.source,
              this.sourceName,
              url,
              subject,
              content,
              content,
              dateStr,
              publishedDateStr,
              new Date(),
              author
            )

            const tmp = "" + article.content + article.subject
            if (tmp.match(this.NOT_INCIDENT_REGEXP) === null) {
              article.tags.add("山岳事故")
            }
            article.tags.add("__private-use")

            article.scraper = NhkLocalArticleScraper.name

            return article
          })
          .filter((article) => article != null)
      })

    if (articles.length == 0) {
      getLogger().error(`cannot scrape ${url}`)
    }
    return articles
  }
}

export class NhkArticleScraper implements ArticleScraper {
  readonly source: string = "nhk"
  readonly sourceName: string = "NHK"

  readonly articleCssSelector: string = "#news_textbody"
  readonly axios: AxiosInstance

  constructor() {
    this.axios = axios.create({
      headers: {
        "User-Agent":
          "mountain-incident-collector (please feel free to contact twitter.com/sett4)",
      },
    })
  }

  canAccept(url: string): boolean {
    return url.startsWith("https://www3.nhk.or.jp/news/")
  }

  async scrape(url: string): Promise<IncidentArticle[]> {
    getLogger().info(`updating ${url} , source ${this.source}`)
    const articles: IncidentArticle[] = await this.axios
      .get(url)
      .then((res) => {
        const { document, text } = parseHtml(res.data)
        return Array.from(document.querySelectorAll(this.articleCssSelector))
          .map((el) => {
            const tmpUpdatedDate: string =
              document
                .querySelector("header.module--header p.title time")
                ?.getAttribute("datetime") || ""
            const subject: string = text(
              "header.module--header p.title span.contentTitle"
            )
            const content: string = el.textContent ?? ""
            const author = "NHK"

            const date = moment.tz(tmpUpdatedDate, "Asia/Tokyo")
            const publishedDateStr: string = date.format()
            const dateStr = date.format()
            const article = new IncidentArticle(
              this.source,
              this.sourceName,
              url,
              subject,
              content,
              content,
              dateStr,
              publishedDateStr,
              new Date(),
              author
            )

            article.tags.add("山岳事故")
            article.tags.add("__private-use")

            article.scraper = NhkArticleScraper.name

            return article
          })
          .filter((article) => article != null)
      })

    if (articles.length == 0) {
      getLogger().error(`cannot scrape ${url}`)
    }
    return articles
  }
}
