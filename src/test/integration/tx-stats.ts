import mongoose from "mongoose";
import { MongoClient } from "mongodb";

/**
 * شمارنده Transactionهای سرور (`serverStatus`). این یک عملیات نظارتی ادمین است؛ کاربر برنامه
 * (نقش حداقلی) عمداً آن را ندارد. وقتی تست‌ها با کاربر برنامه اجرا می‌شوند، متغیر
 * `INTEGRATION_STATS_URI` (اتصال نظارتی جدا، فقط محلی) شمارنده را می‌خواند؛ وگرنه از همان اتصال.
 */
export async function txStats(): Promise<{ committed: number; aborted: number }> {
  const uri = process.env.INTEGRATION_STATS_URI;
  let status: { transactions: { totalCommitted: unknown; totalAborted: unknown } };
  if (uri) {
    const host = new URL(uri).hostname;
    if (host !== "127.0.0.1" && host !== "localhost") throw new Error("INTEGRATION_STATS_URI must be local");
    const client = new MongoClient(uri);
    try {
      await client.connect();
      status = (await client.db("admin").command({ serverStatus: 1 })) as typeof status;
    } finally {
      await client.close();
    }
  } else {
    status = (await mongoose.connection.db!.admin().command({ serverStatus: 1 })) as typeof status;
  }
  return { committed: Number(status.transactions.totalCommitted), aborted: Number(status.transactions.totalAborted) };
}
