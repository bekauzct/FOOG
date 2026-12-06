# Choʻpon AI — foog.uz/choponia

Qoʻychilik uchun raqamli ekotizim: ommaviy landing (uz/ru/en), SMS-kod bilan kirish, fermer kabineti
(suruv, xarajatlar, qoʻylar, hisobot, sozlamalar), admin uchun arizalar va AI yordamchilar uchun **MCP server** (OAuth bilan).

**Stek:** Next.js 15 (App Router, TypeScript strict) · Tailwind v4 (brend tokenlari `@theme` da) · next-intl ·
Prisma + SQLite · Zod · Vitest. Shriftlar (Onest, JetBrains Mono) oʻz serverdan beriladi.

## Sahifalar

| Manzil | Nima |
|---|---|
| `/choponia` → `/choponia/uz` | Landing (13 boʻlim), `/ru`, `/en` |
| `/choponia/uz/kirish` | Telefon + SMS kod bilan kirish |
| `/choponia/uz/kabinet` | Suruv: umumiy koʻrsatkichlar, soʻnggi xarajatlar |
| `/choponia/uz/kabinet/xarajatlar` | Xarajatlar (dizayndagi hammasi + davr filtri, CSV) |
| `/choponia/uz/kabinet/qoylar` | Qoʻylar: qoʻshish, tahrirlash, holat, har biri boʻyicha xarajat |
| `/choponia/uz/kabinet/hisobot` | Toifa / oy / qoʻy boʻyicha hisobot, CSV, chop etish |
| `/choponia/uz/kabinet/sozlamalar` | Profil, ferma, til, MCP tokenlari, ulangan ilovalar |
| `/choponia/uz/kabinet/arizalar` | Faqat admin: landing arizalari va holati |
| `/choponia/uz/maxfiylik` | Maxfiylik siyosati |
| `/choponia/mcp` | MCP server (Streamable HTTP) |

## MCP

Asboblar: `get_farm_summary`, `list_sheep`, `add_sheep`, `update_sheep`, `delete_sheep`, `list_expenses`, `add_expense`, `delete_expense`.

- **Claude.ai** → Settings → Connectors → *Add custom connector* → `https://foog.uz/choponia/mcp`. OAuth oynasida kirib, “Ruxsat berish” ni bosing.
- **Claude Code / Cursor** — kabinet → Sozlamalar → token yarating:
  ```bash
  claude mcp add --transport http chopon https://foog.uz/choponia/mcp --header "Authorization: Bearer chp_..."
  ```

OAuth 2.1: dinamik roʻyxatdan oʻtish (`/api/oauth/register`), PKCE S256, refresh token rotatsiyasi.
Metadata: `/choponia/.well-known/oauth-authorization-server`, `/choponia/.well-known/oauth-protected-resource`.

## Lokal ishga tushirish

```bash
cp .env.example .env        # SITE_URL=http://localhost:3200/choponia
npm install
npx prisma db push
npm run db:seed             # namuna ferma: +998 90 123 45 67
npm run dev                 # http://localhost:3200/choponia
npm test                    # hisob-kitob testlari (jami = 18 390 000)
```

`AUTH_DEMO_CODE=true` boʻlsa SMS kod kirish sahifasida koʻrsatiladi (SMS provayder ulanmaguncha).
Admin raqamlari (`ADMIN_PHONES`) uchun kod hech qachon sahifada koʻrsatilmaydi — faqat server logida.

## Serverga joylash (foog.uz)

Choʻpon AI FOOG repozitoriyasining bir qismi (`foog-code/choponia`) va FOOG serverida QuizPro / Obyektivka kabi
alohida skript bilan ishga tushadi. FOOG avval `install.sh` bilan oʻrnatilgan boʻlishi kerak. Serverda:

```bash
curl -fsSL https://raw.githubusercontent.com/bekauzct/FOOG/claude/practical-hypatia-trzo8f/foog-code/deploy/install-choponia.sh -o ~/install-choponia.sh && sudo bash ~/install-choponia.sh
```

Skript: `/opt/foog` kodini GitHub’dan yangilaydi, `/var/lib/foog/choponia.env` yaratadi (tasodifiy `AUTH_SECRET`;
loyiha papkasidagi `.env` unga symlink), bazani `/var/lib/foog/choponia/chopon.db` da yaratadi, build qiladi,
`foog` foydalanuvchisining PM2 siga `choponia` (127.0.0.1:3200) qilib qoʻshadi va `/etc/nginx/foog.d/choponia.conf`
ni yozadi (`nginx -t` xato bersa — qaytaradi). Yangilash uchun xuddi shu buyruqni qayta ishga tushiring.

### Ishga tushgandan keyin

- **SMS:** Eskiz.uz da shablon tasdiqlangach `/var/lib/foog/choponia.env`: `SMS_PROVIDER=eskiz`, `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `AUTH_DEMO_CODE=false` → `sudo -u foog pm2 reload choponia --update-env`.
  Sinov rejimida (`AUTH_DEMO_CODE=true`) istalgan raqam bilan kirish mumkin — haqiqiy foydalanuvchilar kelishidan oldin oʻchiring.
- **Telegram:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — arizalar botga ham keladi (har doim bazada saqlanadi).
- **Zaxira nusxa:** `/var/lib/foog/choponia/chopon.db` faylini nusxalang.
- **PostgreSQL ga oʻtish:** `prisma/schema.prisma` da `provider = "postgresql"`, `.env` da `DATABASE_URL=postgresql://...`.

## Hisob-kitob qoidalari

`src/lib/calc.ts` — `CLAUDE.md` dagi qoidalar: BUY = qoʻylar narxi; umumiy (sheepId = null) xarajatlar faol qoʻylarga
teng boʻlinadi; 1 qoʻyga = jami / faol qoʻylar; boqish % = (FEED + MED) / BUY × 100. Pul — butun soʻm (Int).
