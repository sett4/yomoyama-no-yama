import { Trie } from "@tanishiking/aho-corasick"
import { IncidentArticle } from "."
import fs from "fs"
import path from "path"
import zlib from "zlib"
import { DictionaryBuilder } from "../mountain/gsi-prefecture/buildDictionary"
import { log } from "../../logger"
import OpenAI from "openai"
import {
  type DbClient,
  findPostExtraById,
  POST_EXTRA_TYPE,
  upsertPostExtra,
} from "@sett4/yomo-yama-db"

export interface ArticlePostProcessor {
  postProcess(article: IncidentArticle): Promise<IncidentArticle>
}

export class AddMountainTagProcessor {
  private mountainTrie: Trie

  constructor() {
    this.mountainTrie = new Trie()
  }

  async initialize() {
    log.info("initializing Mountain name Trie.")
    const stream = fs
      .createReadStream(
        path.join(
          __dirname,
          "../../../src/datasource/mountain/gsi-prefecture/gsi_experimental_nnfpt_with_prefecture.csv.gz"
        )
      )
      .pipe(zlib.createGunzip())

    const dictionaryBuilder = new DictionaryBuilder()
    const mountainList = await dictionaryBuilder.loadMountains(stream)
    this.mountainTrie = await dictionaryBuilder.build(mountainList)
    log.info("initializing Mountain name Trie. finished.")
  }

  async postProcess(article: IncidentArticle): Promise<IncidentArticle> {
    const tags = this.extractMountain(this.mountainTrie, article.content)
    if (tags.length > 0) {
      log.info(`tags ${tags}`)
    }
    tags
      .filter(
        (t) =>
          !t.match(
            "[都道府県]$"
          ) /* 富山県に富山をマッチさせないために富山県を辞書に入れてある。でも、都道府県名は要救助者の住んでいる県としてでることもあるので除外する*/
      )
      .forEach((t) => article.tags.add(t))
    return article
  }

  extractMountain(trie: Trie, content: string): string[] {
    const emitted = trie.parseText(content)

    return Array.from(new Set(emitted.map((e) => e.keyword)))
  }
}

export class ChatGptPostExtraProcessor {
  private openai: OpenAI | undefined
  private db: DbClient
  private chatGptModel: string

  constructor(
    openaiApiKey: string,
    db: DbClient,
    model = process.env.OPENAI_MODEL || "gpt-6-luna"
  ) {
    if (openaiApiKey.trim()) {
      this.openai = new OpenAI({ apiKey: openaiApiKey.trim() })
    } else {
      log.warn("OPENAI_API_KEY is missing. Skipping new article analysis.")
    }
    this.db = db
    this.chatGptModel = model
  }

  async initialize() {
    return Promise.resolve()
  }

  async postProcess(article: IncidentArticle): Promise<IncidentArticle> {
    const tmpPostExtra = await findPostExtraById(
      this.db,
      article.toKey().getId()
    )
    if (tmpPostExtra) {
      log.info({ message: "already processed", key: article.toKey().getId() })
      article = this.updateArticle(article, tmpPostExtra.content || "")
      return article
    }

    if (!this.openai) return article

    const content = `
## 指示
以下の入力テキストはニュース記事です。指示する出力テンプレートに沿って情報を抽出してください。

## 入力テキスト
${article.content}

## 出力の制約
回答はJSONとしてパース可能であること

## 出力テンプレート
{
"articleTags":  <入力テキストを表すタグをArrayで表現。最大5つ>,
"isMountainIncidentArticle": <入力テキストが山岳事故のニュース記事かどうかbooleanで表現>,
"incidentProbability": <isMountainIncidentArticleの確からしさを0-1で表現>,
"isSurveyArticle": <特定の事故ではなく統計的な記事かどうかbooleanで表現>,
"surveyProbability": <isSurveyArticleの確からしさを0-1で表現>,
"summary":  "<入力テキストの230文字以内の要約。事故の概要や事故の発生した場所を含むこと>",
"incidentLocation": ["<事故の場所>", ...],
"mountain": "<事故の発生した山の名前>",
"prefecture": "<都道府県名>",
"incidentDate": "<事故の発生した日をISO 8601形式で>"
}`
    let response
    try {
      response = await this.openai.chat.completions.create({
        model: this.chatGptModel,
        ...(this.chatGptModel === "gpt-6-luna"
          ? { reasoning_effort: "none" as const }
          : {}),
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: content }],
      })
    } catch (e) {
      log.error({
        status: e instanceof OpenAI.APIError ? e.status : undefined,
        key: article.toKey().getId(),
        message: "error occured on asking to ChatGPT. continue...",
      })
      return article
    }

    await new Promise((r) => setTimeout(r, 0.2))

    const answer = response.choices[0]?.message?.content
    log.info({ message: "ChatGPT Answer is", answer })

    if (answer) {
      article = this.updateArticle(article, answer)

      log.info({ postId: article.toKey().getId(), article })
      await upsertPostExtra(this.db, {
        id: article.toKey().getId(),
        type: POST_EXTRA_TYPE.INCIDENT_GPT,
        content: answer,
      })
    }

    return article
  }

  updateArticle(article: IncidentArticle, answer: string): IncidentArticle {
    if (!answer) {
      log.info({ message: "ChatGPT Answer is empty", answer })
      return article
    }

    let parsed
    try {
      parsed = JSON.parse(answer)
    } catch (e) {
      log.error({ message: "cannot parse ChatGPT answer", error: e, answer })
      return article
    }
    if (parsed.isMountainIncidentArticle) {
      article.tags.add("山岳事故")
    } else {
      article.tags.delete("山岳事故")
    }

    if (parsed.isSurveyArticle) {
      article.tags.add("__hidden")
    } else {
      article.tags.delete("__hidden")
    }

    const tags = parsed.articleTags ?? parsed.tags
    if (Array.isArray(tags)) {
      tags.forEach((t: string) => article.tags.add(t))
    }

    if (parsed.prefecture) {
      article.tags.add(parsed.prefecture)
    }

    if (parsed.mountain) {
      article.tags.add(parsed.mountain)
    }

    if (article.tags.has("__private-use") && parsed.summary) {
      article.content = parsed.summary
    }

    log.info({ postId: article.toKey().getId(), article })
    return article
  }
}
