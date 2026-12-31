const { test } = require("node:test")
const assert = require("node:assert/strict")
const YahooIndexScraper = require("../dist/datasource/incident/yahoo").default

test("Yahoo一覧のクラス名やタグが変わっても記事URLを重複なく取得する", async () => {
  const scraper = new YahooIndexScraper()
  const first = "https://news.yahoo.co.jp/articles/abc"
  const second = "https://news.yahoo.co.jp/articles/def"
  scraper.axios.get = async () => ({
    data: `
      <li><a class="new-layout" href="${first}">見出し</a></li>
      <a href="${first}">画像</a>
      <a href="https://news.yahoo.co.jp/topics/123">トピック</a>
      <div><a href="${second}">次の記事</a></div>
    `,
  })

  assert.deepEqual(await scraper.getArticleUrls(), [first, second])
})
