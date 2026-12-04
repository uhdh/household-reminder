// transactions에 ai_classified(AI가 채운 분류 표시) 열 추가. 이 열을 쓰는 코드를 배포하기 "전에" 실행해야 한다.
// 기본은 미리보기(존재 여부만 확인). 실제 반영: npx tsx scripts/migrate-ai-classified.ts --apply
// ADD COLUMN IF NOT EXISTS라 여러 번 실행해도 결과가 같다.
import fs from "node:fs";
import path from "node:path";

const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      process.env[trimmed.slice(0, eqIdx).trim()] = val;
    }
  }
}

import { sql } from "drizzle-orm";
import { getDb } from "../lib/db";

async function main() {
  const db = getDb();
  const apply = process.argv.includes("--apply");
  const existing = await db.execute(sql`
    SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'ai_classified'`);
  console.log(`transactions.ai_classified 열: ${existing.rows.length > 0 ? "있음" : "없음"}`);
  if (!apply) {
    console.log("미리보기만 했습니다. 반영하려면 --apply");
    return;
  }
  await db.execute(sql`ALTER TABLE transactions ADD COLUMN IF NOT EXISTS ai_classified boolean NOT NULL DEFAULT false`);
  console.log("transactions.ai_classified 열 준비 완료");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
