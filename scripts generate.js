import { writeFile, mkdir } from "fs/promises";
import path from "path";
import Papa from "papaparse";

// ENV
const SHEET_CSV = process.env.SHEET_CSV; // Link "Publish to CSV" của tab topics
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const OFFERS = JSON.parse(process.env.OFFERS_JSON || "[]");

// Helpers
async function fetchCSV(url){
  const res = await fetch(url);
  const csv = await res.text();
  return Papa.parse(csv, { header: true }).data;
}
async function ai(prompt){
  if(!GEMINI_API_KEY) return "";
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key="+GEMINI_API_KEY, {
    method: "POST",
    headers: {"Content-Type":"application/json"},
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }]}] })
  });
  const j = await res.json();
  return j.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}
function fm(obj){
  const y = Object.entries(obj).map(([k,v]) => `${k}: ${Array.isArray(v)? JSON.stringify(v): v}`).join("\n");
  return `---\n${y}\n---\n`;
}
function offersByTags(tagsCsv){
  if(!tagsCsv) return "";
  const tags = tagsCsv.split(",").map(s=>s.trim());
  const items = OFFERS.filter(o => tags.includes(o.tag)).slice(0,3);
  if(!items.length) return "";
  return items.map(o => `- ${o.anchor_text}: ${o.affiliate_url}`).join("\n");
}

// Builders
async function buildEmailTemplate(row){
  const variables = row.variables || "{ten_khach},{so_tien},{han_moi}";
  const prompt = `
Bạn là chuyên gia soạn email song ngữ. Tạo nội dung Markdown cho chủ đề: "${row.title}".
Yêu cầu:
- 3 dòng tiêu đề (vi), 3 dòng tiêu đề (en).
- 1 mẫu email tiếng Việt + 1 mẫu tiếng Anh, dùng biến ${variables}.
- 2 biến thể ngắn gọn khác tone (trang trọng / thân thiện).
- 5 câu FAQ ngắn (1–2 câu/FAQ) liên quan bối cảnh.
Không dùng ký tự lạ.`;
  const body = await ai(prompt);

  return `
## Tóm tắt
${row.description || "Mẫu email song ngữ dùng ngay cho tình huống công việc thực tế."}

## Mẫu email
${body}

---
### Công cụ gợi ý
${offersByTags(row.offer_tags) || "- Grammarly / QuillBot / LanguageTool (điền sau)"}

> Nguồn: Kinh nghiệm tổng hợp + tài liệu chính thức  
> Disclosure: Một số link là affiliate, bạn không trả thêm phí.
`;
}

async function buildGeneric(row){
  const intro = await ai(`Viết đoạn mở 120-160 từ, thực tế, cho chủ đề: "${row.title}". Thêm 3 bullet lợi ích.`);
  const faqs = await ai(`Tạo 5 FAQ (Q&A 1-2 câu) cho chủ đề: "${row.title}" bằng tiếng Việt.`);
  return `
${intro}

## Nội dung chính
- Điểm 1
- Điểm 2
- Điểm 3

## Câu hỏi thường gặp
${faqs}

---
### Công cụ gợi ý
${offersByTags(row.offer_tags) || "- (Cập nhật sau)"} 

> Nguồn: ${row.sources || "Nguồn chính thức"}  
> Disclosure: Một số link là affiliate.
`;
}

async function buildPage(row){
  const today = new Date().toISOString().slice(0,10);
  const layout = "post.njk";
  const category = row.category || "email";
  const contentDir = "content";
  await mkdir(contentDir, { recursive: true });

  const mdBody = category.toLowerCase().includes("email")
    ? await buildEmailTemplate(row)
    : await buildGeneric(row);

  const front = fm({
    title: `"${row.title}"`,
    description: `"${row.description || row.keyword || ""}"`,
    keywords: `"${row.keyword || ""}"`,
    last_updated: `"${today}"`,
    layout: `"${layout}"`,
    category: `"${category}"`
  });

  const file = path.join(contentDir, `${row.slug}.md`);
  await writeFile(file, `${front}\n${mdBody}`);
  console.log("Wrote", file);
}

async function main(){
  if(!SHEET_CSV){
    console.error("Missing SHEET_CSV. Hãy đặt secrets SHEET_CSV vào GitHub.");
    process.exit(1);
  }
  const rows = (await fetchCSV(SHEET_CSV))
                .filter(r => (r.status || "").toLowerCase() === "approved" && r.slug && r.title);
  await Promise.all(rows.map(buildPage));
  console.log("Generated", rows.length, "pages");
}
main().catch(e => { console.error(e); process.exit(1); });