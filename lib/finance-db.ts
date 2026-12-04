import {
  pgTable,
  text,
  uuid,
  numeric,
  integer,
  date,
  time,
  boolean,
  timestamp,
  unique,
  jsonb,
} from "drizzle-orm/pg-core";

// 여러 가구(가족) 지원: docs/superpowers/specs/2026-09-24-multi-household-design.md 참고.
export const households = pgTable("households", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(), // 소문자로 저장
  name: text("name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const householdMembers = pgTable(
  "household_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id),
    // user_id 단독 unique: 1인 1가구 정책을 DB로 강제한다(데이터 모델상 여러 가구 소속을 아예
    // 막지는 않는 구조였지만, 초대 수락 경합 등에서 앱 로직만으로는 막을 수 없는 틈이 있어
    // 제약으로 고정했다. 여러 가구 동시 소속을 지원하게 되면 이 제약을 풀어야 한다).
    userId: uuid("user_id").notNull().references(() => users.id).unique(),
    role: text("role").notNull(), // 'owner' | 'member'
    // 로그인 계정과 부부 프로필(people)의 연결. null이면 "지금 누가 보는지 모름" -> 나만 보기 거래를
    // 전부 못 보고 토글도 못 한다(fail-closed). 온보딩/초대 수락/scripts/migrate-private-link.ts가 채운다.
    personId: text("person_id").references(() => people.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  }
);

export const householdInvites = pgTable("household_invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id").notNull().references(() => households.id),
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  usedBy: uuid("used_by").references(() => users.id),
});

export const importMailboxes = pgTable("import_mailboxes", {
  id: uuid("id").primaryKey().defaultRandom(),
  memberId: uuid("member_id").notNull().unique().references(() => householdMembers.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
});

export const importEmails = pgTable("import_emails", {
  id: uuid("id").primaryKey(), // Resend email_id: webhook 재전송을 중복 저장하지 않는다.
  mailboxId: uuid("mailbox_id").notNull().references(() => importMailboxes.id, { onDelete: "cascade" }),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  status: text("status").notNull().default("pending"), // pending / importing / imported / failed
});

export const people = pgTable("people", {
  id: text("id").primaryKey(), // 'husband' | 'wife'(기존 가구), 새 가구는 uuid 문자열
  householdId: uuid("household_id").notNull().references(() => households.id),
  displayName: text("display_name").notNull(),
  // 월 용돈 한도(원). null이면 한도 없음. 본인 행만 본인이 수정한다(settings/members-actions.ts).
  monthlyAllowance: integer("monthly_allowance"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const uploads = pgTable("uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id").notNull().references(() => households.id),
  personId: text("person_id").notNull().references(() => people.id),
  sourceFilename: text("source_filename").notNull(),
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  isActive: boolean("is_active").notNull().default(true),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assetItems = pgTable("asset_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id").notNull().references(() => households.id),
  uploadId: uuid("upload_id").notNull().references(() => uploads.id, { onDelete: "cascade" }),
  personId: text("person_id").notNull().references(() => people.id),
  side: text("side").notNull(), // 'asset' | 'debt'
  category: text("category").notNull(),
  productName: text("product_name"),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull().default("0"),
  // 뱅크샐러드 내보내기에는 없는, 수기 관리 투자 대시보드에서 보강한 투자원금(취득원가)
  costBasis: numeric("cost_basis", { precision: 18, scale: 2 }),
  // 수기 관리 투자 대시보드에서 보강한 섹터 분류 (예: 국내 반도체, 미국 빅테크/나스닥 등)
  sector: text("sector"),
});

// 현금·예적금 계좌별 연 금리(%). 뱅크샐러드 내보내기에는 금리가 없어 사용자가 직접 입력한다.
// asset_items는 업로드마다 새로 만들어지므로 (가구, 보유자, 상품명)으로 묶어 업로드가 바뀌어도 유지한다.
export const depositRates = pgTable(
  "deposit_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id),
    personId: text("person_id").notNull(),
    productName: text("product_name").notNull(),
    ratePct: numeric("rate_pct", { precision: 6, scale: 3 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.householdId, table.personId, table.productName)]
);

// 직접 입력하는 부동산(시세)과 그 집에 묶인 대출(asset_items 부채의 `${personId}|${productName}` 키 목록).
// 금융자산 그래프와 따로 보여주고, 순자산은 "부동산 포함"으로 따로 계산한다.
export const realAssets = pgTable("real_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id").notNull().references(() => households.id),
  name: text("name").notNull(),
  value: numeric("value", { precision: 16, scale: 0 }).notNull(),
  loanKeys: jsonb("loan_keys").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 미래 계획 화면의 가정값·이벤트·은퇴·대출 설정. 가구당 한 행(JSON). 형태는 lib/plan-settings.ts가 검증한다.
export const planSettings = pgTable("plan_settings", {
  householdId: uuid("household_id").primaryKey().references(() => households.id),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 자산 카테고리별 목표 배분 비중(%). 사용자가 대시보드에서 직접 설정하며,
// 뱅크샐러드 데이터와 무관하게 수기로 관리한다.
export const allocationTargets = pgTable(
  "allocation_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id),
    category: text("category").notNull(),
    targetPct: numeric("target_pct", { precision: 5, scale: 2 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.householdId, table.category)]
);

export const transactions = pgTable("transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id").notNull().references(() => households.id),
  uploadId: uuid("upload_id").notNull().references(() => uploads.id, { onDelete: "cascade" }),
  personId: text("person_id").notNull().references(() => people.id),
  txnDate: date("txn_date").notNull(),
  txnTime: time("txn_time"),
  txnType: text("txn_type").notNull(), // '수입' | '지출' | '이체'
  category: text("category"),
  subcategory: text("subcategory"),
  description: text("description"),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  paymentMethod: text("payment_method"),
  // 아래는 원본 뱅크샐러드 내보내기에는 없는, "우리집 자산흐름" 정리 과정에서 계산해 보강하는 파생 필드
  stdCategory: text("std_category"), // 카테고리매핑을 통해 정규화한 표준카테고리. 매핑이 없으면 null(미분류)
  included: boolean("included").notNull().default(true), // 자기계좌이체 등을 제외한, 수입/지출 집계에 포함할지 여부
  isInternalTransfer: boolean("is_internal_transfer").notNull().default(false), // 짝이 맞는 자기계좌이체로 판정됐는지(참고용)
  beneficiary: text("beneficiary").notNull(), // 'husband' | 'wife' | 'joint' - 누구를 위해 쓴 지출인지, 기본값은 업로드한 사람이며 건별로 수정 가능
  // 사용자가 세부 내역에서 직접 카테고리를 바꾼 거래는 true. true인 동안은 rederiveTransactions(매핑/규칙
  // 변경·삭제에 따른 일괄 재계산)가 절대 건드리지 않는다. "미분류로 되돌리기"를 하면 다시 false가 되어
  // 자동 분류(rederiveTransactions)로 복귀한다.
  categoryLocked: boolean("category_locked").notNull().default(false),
  // "나만 보기": true면 같은 가구의 다른 구성원에게는 날짜와 "비공개 거래"만 보이고 금액·내용은 숨겨진다
  // (합계·예산 집계에는 포함). 조회 계층(lib/spending-private.ts)이 마스킹한다.
  isPrivate: boolean("is_private").notNull().default(false),
  // 규칙·매핑·이력으로 분류되지 않아 AI(Claude)가 채운 분류면 true. rederiveTransactions가 규칙으로 다시
  // 계산해도 결과가 미분류(null)일 때는 AI 분류를 지우지 않는다(규칙이 생기면 규칙이 이긴다).
  aiClassified: boolean("ai_classified").notNull().default(false),
});

// 뱅크샐러드 원본 (타입, 대분류, 소분류) 조합을 표준카테고리로 정규화하는 매핑 테이블. 수기로 관리한다.
export const categoryMappings = pgTable(
  "category_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id),
    txnType: text("txn_type").notNull(), // '수입' | '지출' | '이체'
    rawCategory: text("raw_category").notNull(),
    rawSubcategory: text("raw_subcategory").notNull(),
    stdCategory: text("std_category").notNull(),
  },
  (table) => [unique().on(table.householdId, table.txnType, table.rawCategory, table.rawSubcategory)]
);

export const categoryRules = pgTable(
  "category_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id),
    txnType: text("txn_type").notNull(),
    paymentMethod: text("payment_method").notNull(),
    stdCategory: text("std_category").notNull(),
  },
  (table) => [unique().on(table.householdId, table.txnType, table.paymentMethod)]
);

export const categoryKeywordRules = pgTable(
  "category_keyword_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id),
    txnType: text("txn_type").notNull(), // '수입' | '지출' | '이체' | '전체'
    keyword: text("keyword").notNull(),
    stdCategory: text("std_category").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.householdId, table.keyword)]
);

// 표준카테고리별 성격(고정비/변동비/고정수입/변동수입)과 월 예산 목표. 수기로 관리한다.
export const budgetCategories = pgTable(
  "budget_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // '고정비' | '변동비' | '고정수입' | '변동수입'
    sortOrder: numeric("sort_order", { precision: 6, scale: 0 }).notNull().default("0"),
    monthlyBudget: numeric("monthly_budget", { precision: 18, scale: 2 }),
  },
  (table) => [unique().on(table.householdId, table.name)]
);
