import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Book, Page } from "./types.js";

/**
 * Single-table layout, partitioned by user:
 *   pk = USER#<sub>   sk = BOOK#<bookId>             data = Book
 *   pk = USER#<sub>   sk = PAGE#<bookId>#<nodeId>    data = Page
 *   pk = USER#<sub>   sk = USAGE#<yyyy-mm-dd>        count
 */
export interface Store {
  listBooks(user: string): Promise<Book[]>;
  getBook(user: string, id: string): Promise<Book | null>;
  putBook(user: string, book: Book): Promise<void>;
  deleteBook(user: string, id: string): Promise<void>;
  getPage(user: string, bookId: string, nodeId: string): Promise<Page | null>;
  putPage(user: string, page: Page): Promise<void>;
  deletePages(user: string, bookId: string, nodeIds?: string[]): Promise<void>;
  /** Increments today's generation counter and returns the new value. */
  bumpUsage(user: string): Promise<number>;
}

const pk = (u: string) => `USER#${u}`;

export class DynamoStore implements Store {
  private db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  });
  constructor(private table: string) {}

  async listBooks(user: string) {
    const out: Book[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.db.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: "pk = :pk and begins_with(sk, :p)",
          ExpressionAttributeValues: { ":pk": pk(user), ":p": "BOOK#" },
          ExclusiveStartKey: start,
        }),
      );
      for (const i of r.Items ?? []) out.push(i.data as Book);
      start = r.LastEvaluatedKey;
    } while (start);
    return out;
  }
  async getBook(user: string, id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { pk: pk(user), sk: `BOOK#${id}` } }));
    return (r.Item?.data as Book) ?? null;
  }
  async putBook(user: string, book: Book) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { pk: pk(user), sk: `BOOK#${book.id}`, data: book } }));
  }
  async deleteBook(user: string, id: string) {
    await this.deletePages(user, id);
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { pk: pk(user), sk: `BOOK#${id}` } }));
  }
  async getPage(user: string, bookId: string, nodeId: string) {
    const r = await this.db.send(
      new GetCommand({ TableName: this.table, Key: { pk: pk(user), sk: `PAGE#${bookId}#${nodeId}` } }),
    );
    return (r.Item?.data as Page) ?? null;
  }
  async putPage(user: string, page: Page) {
    await this.db.send(
      new PutCommand({ TableName: this.table, Item: { pk: pk(user), sk: `PAGE#${page.bookId}#${page.nodeId}`, data: page } }),
    );
  }
  async deletePages(user: string, bookId: string, nodeIds?: string[]) {
    let keys: string[];
    if (nodeIds) keys = nodeIds.map((n) => `PAGE#${bookId}#${n}`);
    else {
      keys = [];
      let start: Record<string, unknown> | undefined;
      do {
        const r = await this.db.send(
          new QueryCommand({
            TableName: this.table,
            KeyConditionExpression: "pk = :pk and begins_with(sk, :p)",
            ExpressionAttributeValues: { ":pk": pk(user), ":p": `PAGE#${bookId}#` },
            ProjectionExpression: "sk",
            ExclusiveStartKey: start,
          }),
        );
        for (const i of r.Items ?? []) keys.push(i.sk as string);
        start = r.LastEvaluatedKey;
      } while (start);
    }
    await Promise.all(keys.map((sk) => this.db.send(new DeleteCommand({ TableName: this.table, Key: { pk: pk(user), sk } }))));
  }
  async bumpUsage(user: string) {
    const day = new Date().toISOString().slice(0, 10);
    const r = await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { pk: pk(user), sk: `USAGE#${day}` },
        UpdateExpression: "ADD #c :one SET #ttl = if_not_exists(#ttl, :ttl)",
        ExpressionAttributeNames: { "#c": "count", "#ttl": "ttl" },
        ExpressionAttributeValues: { ":one": 1, ":ttl": Math.floor(Date.now() / 1000) + 3 * 86400 },
        ReturnValues: "UPDATED_NEW",
      }),
    );
    return Number(r.Attributes?.count ?? 1);
  }
}

/** JSON-file store for local development. */
export class FileStore implements Store {
  private file: string;
  private data: Record<string, unknown> = {};
  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, "db.json");
    if (existsSync(this.file)) this.data = JSON.parse(readFileSync(this.file, "utf8"));
  }
  private save() {
    writeFileSync(this.file, JSON.stringify(this.data, null, 1));
  }
  private k = (u: string, sk: string) => `${pk(u)}|${sk}`;
  async listBooks(user: string) {
    const pre = this.k(user, "BOOK#");
    return Object.entries(this.data).filter(([k]) => k.startsWith(pre)).map(([, v]) => v as Book);
  }
  async getBook(user: string, id: string) {
    return (this.data[this.k(user, `BOOK#${id}`)] as Book) ?? null;
  }
  async putBook(user: string, book: Book) {
    this.data[this.k(user, `BOOK#${book.id}`)] = book;
    this.save();
  }
  async deleteBook(user: string, id: string) {
    await this.deletePages(user, id);
    delete this.data[this.k(user, `BOOK#${id}`)];
    this.save();
  }
  async getPage(user: string, bookId: string, nodeId: string) {
    return (this.data[this.k(user, `PAGE#${bookId}#${nodeId}`)] as Page) ?? null;
  }
  async putPage(user: string, page: Page) {
    this.data[this.k(user, `PAGE#${page.bookId}#${page.nodeId}`)] = page;
    this.save();
  }
  async deletePages(user: string, bookId: string, nodeIds?: string[]) {
    const pre = this.k(user, `PAGE#${bookId}#`);
    for (const key of Object.keys(this.data)) {
      if (!key.startsWith(pre)) continue;
      if (!nodeIds || nodeIds.includes(key.slice(pre.length))) delete this.data[key];
    }
    this.save();
  }
  async bumpUsage(user: string) {
    const key = this.k(user, `USAGE#${new Date().toISOString().slice(0, 10)}`);
    const n = ((this.data[key] as number) ?? 0) + 1;
    this.data[key] = n;
    this.save();
    return n;
  }
}
