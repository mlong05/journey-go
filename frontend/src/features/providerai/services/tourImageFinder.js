/**
 * Tự động tìm ảnh thật (HTTPS) ĐÚNG ĐỊA DANH / ĐIỂM ĐẾN / HIỆN VẬT cho tour do AI tạo:
 * - coverImageUrl: 1 ảnh bìa riêng đúng chủ đề/địa danh tour
 * - images: 5 ảnh tour (không trùng ảnh bìa) ưu tiên lấy từ đúng các điểm đến trong tour
 * - stopImages: ảnh riêng cho từng điểm đến + ảnh văn hóa + ảnh từng hiện vật
 *
 * Chiến lược 4 tầng ưu tiên độ chính xác địa danh:
 * 1) Wikipedia Tiếng Việt (`vi.wikipedia.org`) & Tiếng Anh (`en.wikipedia.org`) `pageimages`
 *    -> Ảnh đại diện chuẩn do cộng đồng kiểm duyệt cho ĐÚNG địa danh (Chùa Linh Ứng, Bán đảo Sơn Trà, Hội An, Non Nước…).
 * 2) Wikimedia Commons (`commons.wikimedia.org`) tìm file ảnh JPEG/WEBP theo đúng tên địa danh & từ khóa
 *    (lọc bỏ bản đồ, logo, cờ, biểu đồ, ảnh quá nhỏ).
 * 3) Openverse API (`api.openverse.org`) với bộ lọc độ liên quan chặt (phải khớp địa danh, tránh ảnh lạc đề).
 * 4) Dự phòng cuối (chỉ khi mất mạng / không tìm thấy ảnh): pool ảnh du lịch Việt Nam đã kiểm chứng (không dùng ảnh nước ngoài).
 */

const VI_WIKI_API = "https://vi.wikipedia.org/w/api.php";
const EN_WIKI_API = "https://en.wikipedia.org/w/api.php";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const OPENVERSE_API = "https://api.openverse.org/v1/images/";

/**
 * Pool ảnh dự phòng thuần Việt Nam (chỉ dùng khi toàn bộ API tìm ảnh trực tuyến không trả kết quả).
 * Mọi URL đều thuộc images.unsplash.com đã kiểm chứng HTTP 200 trong JourneyGo.
 */
export const VERIFIED_TRAVEL_IMAGE_POOL = [
  "https://images.unsplash.com/photo-1528127269322-539801943592?w=1200&q=80", // Vịnh Hạ Long
  "https://images.unsplash.com/photo-1557750255-c76072a7aad1?w=1200&q=80", // Phố cổ Hội An
  "https://images.unsplash.com/photo-1509030450996-dd1a26dda07a?w=1200&q=80", // Tràng An / Ninh Bình
  "https://images.unsplash.com/photo-1583417319070-4a69db38a482?w=1200&q=80", // TP.HCM / Kiến trúc Việt Nam
  "https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?w=1200&q=80", // Biển đảo miền Trung
  "https://images.unsplash.com/photo-1504457047772-27faf1c00561?w=1200&q=80", // Cảnh quan núi non Việt Nam
  "https://images.unsplash.com/photo-1528181304800-259b08848526?w=1200&q=80", // Chùa chiền Á Đông
  "https://images.unsplash.com/photo-1544735716-392fe2489ffa?w=1200&q=80", // Phong cảnh thiên nhiên
  "https://images.unsplash.com/photo-1563245372-f21724e3856d?w=1200&q=80", // Ẩm thực truyền thống
  "https://images.unsplash.com/photo-1540541338287-41700207dee6?w=1200&q=80", // Biển xanh nghỉ dưỡng
  "https://images.unsplash.com/photo-1590523277543-a94d2e4eb00b?w=1200&q=80", // Vịnh biển miền Trung
  "https://images.unsplash.com/photo-1578662996442-48f60103fc96?w=1200&q=80", // Thủ công mỹ nghệ
  "https://images.unsplash.com/photo-1516690561799-46d8f74f9abf?w=1200&q=80", // Đảo & vịnh biển
  "https://images.unsplash.com/photo-1544986581-efac024faf62?w=1200&q=80", // Ẩm thực địa phương
];

const JUNK_FILE_RE = /(?:^|[\s/_.-])(map|bản[_ ]đồ|ban[_ ]do|locator|logo|icon|flag|coat[_ ]of[_ ]arms|emblem|seal|stamp|diagram|chart|graph|signature|blank|stub|question[_ ]mark|commons-logo|wiki|portrait[_ ]of|location|district|province[_ ]map)(?:[\s/_.-]|$)/i;

const RELEVANCE_STOPWORDS = new Set([
  "the", "and", "with", "for", "from", "vietnam", "viet", "nam", "anh", "photo", "image",
  "old", "new", "city", "in", "of", "at", "on", "a", "an", "tour", "kham", "pha", "hanh",
  "trinh", "trai", "nghiem", "van", "hoa", "di", "san", "du", "lich", "truyen", "thong",
  "vietnamese", "traditional", "cultural", "heritage", "travel", "ancient", "historic",
]);

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function tokenizeQuery(text) {
  return normalizeText(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !RELEVANCE_STOPWORDS.has(w));
}

function hashString(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Kiểm tra URL ảnh hợp lệ (HTTPS, độ dài < 980, không phải SVG/bản đồ/logo). */
export function isGoodImageUrl(url, titleHint = "") {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith("https://")) return false;
  if (trimmed.length > 980) return false;
  const lower = trimmed.toLowerCase();
  if (/\.(svg|pdf|tif|tiff|ogv|webm|mp4|mp3|ogg)(\?|$)/i.test(lower)) return false;
  if (JUNK_FILE_RE.test(decodeSafe(trimmed)) || JUNK_FILE_RE.test(titleHint)) return false;
  return true;
}

function decodeSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Tách tên điểm đến ghép thành các cụm địa danh cụ thể để tìm chính xác trên Wikipedia/Commons.
 * VD: "Bán đảo Sơn Trà & Chùa Linh Ứng" -> ["Bán đảo Sơn Trà & Chùa Linh Ứng", "Bán đảo Sơn Trà", "Chùa Linh Ứng"]
 */
export function splitLandmarkQueries(name, keyword = "") {
  const queries = [];
  const add = (q) => {
    const clean = String(q || "").replace(/\s+/g, " ").trim();
    if (clean.length >= 3 && !queries.includes(clean)) queries.push(clean);
  };

  if (name) {
    const parts = String(name)
      .split(/(?:\s*(?:&|–|—|-|\+|,|\/)\s*|\s+và\s+)/i)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3);
    // Ưu tiên cụm địa danh riêng lẻ trước (VD "Chùa Linh Ứng", "Bán đảo Sơn Trà") vì Wikipedia có bài riêng cho từng nơi
    for (const part of parts) add(part);
    add(name);
  }
  if (keyword) add(keyword);
  return queries;
}

async function fetchJsonWithTimeout(url, { timeoutMs = 6000, signal } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener("abort", onOuterAbort, { once: true });

  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

/**
 * Tầng 1: Tìm ảnh đại diện bài viết trên Wikipedia (VI hoặc EN) cho đúng địa danh.
 * Ảnh dẫn đầu bài Wikipedia có độ chính xác địa danh rất cao.
 */
export async function searchWikipediaLeadImages(query, { lang = "vi", limit = 3, signal } = {}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return [];

  const endpoint = lang === "en" ? EN_WIKI_API : VI_WIKI_API;
  const params = new URLSearchParams({
    origin: "*",
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: cleanQuery,
    gsrlimit: String(Math.min(limit * 2 + 2, 8)),
    prop: "pageimages",
    piprop: "thumbnail",
    pithumbsize: "1200",
    pilicense: "any",
  });

  const data = await fetchJsonWithTimeout(`${endpoint}?${params.toString()}`, { signal });
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== "object") return [];

  const queryTokens = tokenizeQuery(cleanQuery);
  const pages = Object.values(pagesObj)
    .filter((p) => p?.thumbnail?.source)
    .map((p) => {
      const titleNorm = normalizeText(p.title || "");
      const matched = queryTokens.reduce((acc, t) => acc + (titleNorm.includes(t) ? 1 : 0), 0);
      return { page: p, matched, index: Number(p.index || 99) };
    })
    .filter(({ page, matched }) => {
      const src = page.thumbnail.source;
      const w = Number(page.thumbnail.width || 0);
      const h = Number(page.thumbnail.height || 0);
      if (!isGoodImageUrl(src, page.title || "")) return false;
      if (w > 0 && h > 0 && (w < 400 || h < 240)) return false;
      // Yêu cầu tiêu đề bài Wikipedia có liên quan ít nhất 1 từ khóa địa danh (nếu query có token)
      if (queryTokens.length > 0 && matched === 0) return false;
      return true;
    })
    .sort((a, b) => (b.matched - a.matched) || (a.index - b.index));

  const urls = [];
  for (const { page } of pages) {
    const src = page.thumbnail.source.trim();
    if (!urls.includes(src)) urls.push(src);
    if (urls.length >= limit) break;
  }
  return urls;
}

/**
 * Tầng 2: Tìm ảnh trực tiếp trên Wikimedia Commons theo tên địa danh / hiện vật.
 * Trả về URL thumbnail 1200px (nhẹ, nhanh, chuẩn HTTPS).
 */
export async function searchWikimediaCommonsImages(query, { limit = 5, signal } = {}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return [];

  const params = new URLSearchParams({
    origin: "*",
    action: "query",
    format: "json",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${cleanQuery} filetype:bitmap`,
    gsrlimit: String(Math.min(limit * 3, 18)),
    prop: "imageinfo",
    iiprop: "url|mime|size",
    iiurlwidth: "1200",
  });

  const data = await fetchJsonWithTimeout(`${COMMONS_API}?${params.toString()}`, { signal });
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== "object") return [];

  const tokens = tokenizeQuery(cleanQuery);
  const scored = Object.values(pagesObj)
    .map((p) => {
      const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
      const url = info?.thumburl || info?.url || "";
      const mime = String(info?.mime || "").toLowerCase();
      const width = Number(info?.thumbwidth || info?.width || 0);
      const height = Number(info?.thumbheight || info?.height || 0);
      const titleNorm = normalizeText(p?.title || "");
      const matched = tokens.reduce((acc, t) => acc + (titleNorm.includes(t) ? 1 : 0), 0);
      const landscapeBonus = width > height ? 1 : 0;
      return { url, mime, width, height, title: p?.title || "", matched, landscapeBonus };
    })
    .filter((item) => {
      if (!item.url) return false;
      if (item.mime && !/^image\/(jpeg|jpg|webp|png)$/i.test(item.mime)) return false;
      if (!isGoodImageUrl(item.url, item.title)) return false;
      if (item.width > 0 && item.height > 0 && (item.width < 450 || item.height < 280)) return false;
      // Ảnh Commons phải khớp ít nhất 1 token địa danh trong tên file
      if (tokens.length > 0 && item.matched === 0) return false;
      return true;
    })
    .sort((a, b) => (b.matched - a.matched) || (b.landscapeBonus - a.landscapeBonus));

  const urls = [];
  for (const item of scored) {
    const clean = item.url.trim();
    if (!urls.includes(clean)) urls.push(clean);
    if (urls.length >= limit) break;
  }
  return urls;
}

/** Điểm liên quan giữa từ khóa và 1 kết quả Openverse (tiêu đề + tags). */
function scoreOpenverseResult(item, tokens) {
  if (!tokens.length) return 0;
  const haystack = normalizeText([
    item?.title,
    ...(Array.isArray(item?.tags) ? item.tags.map((t) => t?.name) : []),
  ].filter(Boolean).join(" "));
  return tokens.reduce((score, token) => score + (haystack.includes(token) ? 1 : 0), 0);
}

/**
 * Tầng 3: Tìm bổ sung qua Openverse với ngưỡng khớp chặt (tránh ảnh lạc đề).
 */
export async function searchOpenverseImages(query, { limit = 4, signal } = {}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return [];
  const params = new URLSearchParams({
    q: cleanQuery,
    page_size: String(Math.min(limit * 3, 16)),
    aspect_ratio: "wide",
    mature: "false",
  });

  const data = await fetchJsonWithTimeout(`${OPENVERSE_API}?${params.toString()}`, { timeoutMs: 5000, signal });
  const results = Array.isArray(data?.results) ? data.results : [];
  const tokens = tokenizeQuery(cleanQuery);
  // Nếu có >= 2 từ khóa địa danh, bắt buộc khớp tối thiểu 2 từ để tránh lấy nhầm ảnh chung chung (vd: "stone", "beach")
  const minScore = tokens.length >= 2 ? 2 : Math.min(1, tokens.length);

  const scored = results
    .map((item) => ({ item, score: scoreOpenverseResult(item, tokens) }))
    .filter(({ item, score }) => {
      const url = item?.url;
      const width = Number(item?.width || 0);
      const height = Number(item?.height || 0);
      if (!isGoodImageUrl(url, item?.title || "")) return false;
      if (width > 0 && height > 0 && (width < 500 || height < 320 || width <= height)) return false;
      return score >= minScore;
    })
    .sort((a, b) => b.score - a.score);

  const urls = [];
  for (const { item } of scored) {
    const url = item.url.trim();
    if (!urls.includes(url)) urls.push(url);
    if (urls.length >= limit) break;
  }
  return urls;
}

/** Tìm tập ảnh chính xác cho 1 địa danh (kết hợp Wikipedia VI → Wikipedia EN → Wikimedia Commons → Openverse). */
async function searchLandmarkImages({ name = "", keyword = "", limit = 4, signal } = {}) {
  const queries = splitLandmarkQueries(name, keyword);
  if (queries.length === 0) return [];

  const collected = [];
  const pushUnique = (list) => {
    for (const u of list || []) {
      if (!collected.includes(u)) collected.push(u);
    }
  };

  // 1) Wikipedia VI cho từng cụm địa danh cụ thể (nhanh & đúng nhất với địa danh Việt Nam)
  const viResults = await Promise.all(
    queries.slice(0, 2).map((q) => searchWikipediaLeadImages(q, { lang: "vi", limit: 2, signal })),
  );
  viResults.forEach(pushUnique);

  // 2) Wikimedia Commons cho cụm địa danh đầu + từ khóa tiếng Anh (lấy thêm nhiều góc chụp đẹp của cùng địa danh)
  if (collected.length < limit) {
    const commonsQueries = [queries[0], keyword].filter(Boolean);
    const uniqueCommonsQ = [...new Set(commonsQueries)].slice(0, 2);
    const commonsResults = await Promise.all(
      uniqueCommonsQ.map((q) => searchWikimediaCommonsImages(q, { limit: 4, signal })),
    );
    commonsResults.forEach(pushUnique);
  }

  // 3) Wikipedia EN nếu vẫn thiếu ảnh
  if (collected.length < limit && keyword) {
    const enResults = await searchWikipediaLeadImages(keyword, { lang: "en", limit: 2, signal });
    pushUnique(enResults);
  }

  // 4) Openverse chặt chẽ nếu vẫn chưa đủ
  if (collected.length < limit && (keyword || queries[0])) {
    const ovResults = await searchOpenverseImages(keyword || queries[0], { limit: 3, signal });
    pushUnique(ovResults);
  }

  return collected.slice(0, Math.max(limit, 6));
}

/**
 * Trả về bộ ảnh đầy đủ, ĐÚNG ĐỊA DANH và không trùng lặp cho 1 tour do AI tạo:
 * - coverImageUrl: 1 ảnh bìa riêng đúng địa danh chính của tour
 * - images: 5 ảnh tour (không trùng coverImageUrl), ưu tiên lấy từ ảnh các điểm đến & từ khóa địa danh của tour
 * - stopImages: ảnh riêng cho từng điểm đến + ảnh văn hóa + ảnh từng hiện vật
 */
export async function findImagesForGeneratedTour(generatedTour, { signal } = {}) {
  const title = generatedTour?.basicInfo?.title || "Du lịch Việt Nam";
  const tourKeywords = Array.isArray(generatedTour?.basicInfo?.imageKeywords)
    ? generatedTour.basicInfo.imageKeywords.filter(Boolean)
    : [];
  const stops = Array.isArray(generatedTour?.stops) ? generatedTour.stops : [];

  const used = new Set();
  const pickUniqueFrom = (candidates, count) => {
    const picked = [];
    for (const url of candidates) {
      if (!isGoodImageUrl(url) || used.has(url)) continue;
      used.add(url);
      picked.push(url);
      if (picked.length >= count) break;
    }
    return picked;
  };

  // Tìm song song ảnh cho từng điểm đến (ưu tiên cao nhất vì đây là các địa danh cụ thể của tour!)
  const stopCandidateBuckets = await Promise.all(
    stops.slice(0, 6).map((stop) => searchLandmarkImages({
      name: stop?.name || "",
      keyword: stop?.imageKeyword || "",
      limit: 5,
      signal,
    })),
  );

  // Tìm thêm ảnh theo từ khóa địa danh tổng thể của tour (VD: "Đà Nẵng", "Phố cổ Hội An", "Cầu Rồng Đà Nẵng")
  const tourKeywordBuckets = await Promise.all(
    (tourKeywords.length > 0 ? tourKeywords.slice(0, 3) : [title]).map((kw) => searchLandmarkImages({
      name: kw,
      keyword: kw,
      limit: 4,
      signal,
    })),
  );

  const liveTourCandidates = tourKeywordBuckets.flat();
  const allStopCandidates = stopCandidateBuckets.flat();
  // Gộp ưu tiên: ảnh theo từ khóa địa danh tour + ảnh thật của chính các điểm đến trong tour
  const allRelevantLive = [...liveTourCandidates, ...allStopCandidates];

  // Xoay vòng pool dự phòng thuần Việt Nam (chỉ dùng khi mọi nguồn live không có ảnh)
  const poolOffset = hashString(title) % VERIFIED_TRAVEL_IMAGE_POOL.length;
  const rotatedPool = [
    ...VERIFIED_TRAVEL_IMAGE_POOL.slice(poolOffset),
    ...VERIFIED_TRAVEL_IMAGE_POOL.slice(0, poolOffset),
  ];

  // 1) Ảnh bìa (1 ảnh đẹp nhất đúng địa danh của tour)
  const [coverImageUrl] = pickUniqueFrom([...allRelevantLive, ...rotatedPool], 1);

  // 2) Bộ 5 ảnh tour (không trùng ảnh bìa) — ưu tiên xen kẽ ảnh của từng điểm đến để đủ mặt các điểm trong tour
  const interleavedStops = [];
  const maxBucketLen = Math.max(0, ...stopCandidateBuckets.map((b) => b.length));
  for (let round = 0; round < maxBucketLen; round += 1) {
    for (const bucket of stopCandidateBuckets) {
      if (bucket[round]) interleavedStops.push(bucket[round]);
    }
  }
  const images = pickUniqueFrom([...interleavedStops, ...liveTourCandidates, ...allStopCandidates, ...rotatedPool], 5);

  // 3) Ảnh cho từng điểm đến và từng hiện vật bên trong điểm đến
  const stopImages = await Promise.all(
    stops.map(async (stop, idx) => {
      const specificLive = stopCandidateBuckets[idx] || [];
      // Điểm đến ưu tiên lấy đúng ảnh của điểm đến đó (cho phép dùng lại ảnh của chính điểm đó nếu đã dùng ở gallery tour, để KHÔNG bị rơi sang ảnh lạc đề!)
      const [uniqueStopUrl] = pickUniqueFrom(specificLive, 1);
      const imageUrl = uniqueStopUrl || specificLive[0] || pickUniqueFrom([...allRelevantLive, ...rotatedPool], 1)[0] || rotatedPool[idx % rotatedPool.length];
      const culturalImages = pickUniqueFrom(specificLive, 1);

      const rawArtifacts = Array.isArray(stop?.artifacts) ? stop.artifacts.slice(0, 4) : [];
      const artifactSearchLists = await Promise.all(
        rawArtifacts.map((art) => searchLandmarkImages({
          name: art?.name || "",
          keyword: art?.imageKeyword || "",
          limit: 2,
          signal,
        })),
      );
      const artifactImages = rawArtifacts.map((_, aIdx) => {
        const artLive = artifactSearchLists[aIdx] || [];
        const [artUrl] = pickUniqueFrom([...artLive, ...specificLive], 1);
        // Nếu hiện vật không có ảnh riêng -> ưu tiên dùng ảnh của đúng điểm đến chứa hiện vật đó thay vì ảnh ngẫu nhiên
        return artUrl || artLive[0] || specificLive[0] || rotatedPool[(idx * 3 + aIdx + 1) % rotatedPool.length];
      });

      return {
        imageUrl,
        culturalImages,
        artifactImages,
      };
    }),
  );

  return {
    coverImageUrl,
    images,
    stopImages,
  };
}
