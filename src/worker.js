const SESSION_DAYS = 7;
const encoder = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}
function id() {
  return crypto.randomUUID();
}
function b64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
function fromB64(s) {
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  return `${b64(salt)}.${b64(bits)}`;
}
async function verifyPassword(password, stored) {
  const [saltPart, hashPart] = (stored || "").split(".");
  if (!saltPart || !hashPart) return false;
  const candidate = await hashPassword(password, fromB64(saltPart));
  return constantTimeEqual(candidate.split(".")[1], hashPart);
}
function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function sha256(value) {
  return b64(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}
function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const part = raw.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}
function setCookie(token) {
  return `lk_session=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}
async function currentUser(request, env) {
  const token = cookieValue(request, "lk_session");
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(`
    SELECT u.id, u.full_name, u.username, u.role, u.class_type, u.starts_at, u.expires_at, u.active,
           s.expires_at AS session_expires
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at > datetime('now')
  `).bind(tokenHash).first();
  if (!row || !row.active) return null;
  if (row.role === "student") {
    const today = new Date().toISOString().slice(0, 10);
    if (row.starts_at && row.starts_at > today) return { ...row, expired: true };
  }
  return row;
}
function requireAdmin(user) {
  return user && user.role === "admin";
}
async function bodyJson(request) {
  try { return await request.json(); } catch { return {}; }
}
function safeUser(row) {
  return {
    id: row.id, fullName: row.full_name, username: row.username, role: row.role,
    classType: row.class_type, classCategory: row.class_category || row.class_type, startsAt: row.starts_at, expiresAt: row.expires_at,
    active: !!row.active, approvalStatus: row.approval_status || "approved", createdAt: row.created_at || null
  };
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/health" && method === "GET") {
    return json({ ok: true, service: "La'Dream Kitchen Online Classes" });
  }

  // Public pricing, contact, banking instructions and homepage advert.
  if (path === "/api/public-settings" && method === "GET") {
    const rows = await env.DB.prepare("SELECT setting_key, setting_value FROM site_settings").all();
    const settings = Object.fromEntries(rows.results.map(r => [r.setting_key, r.setting_value]));
    let prices = { vegetarian: 150, nonveg: 100, combined: 100, festive: 100, diwali: 100 };
    let bankDetails = { bankName:"FNB/RMB", accountName:"Veronica Solomon", accountNumber:"63077468271", accountType:"Savings Account", branchCode:"250655", paymentReference:"Use your name as reference.", paymentInstructions:"Please send a screenshot of POP on this WhatsApp." };
    let advert = { enabled: false, title: "", message: "" };
    try { if (settings.class_prices) prices = { ...prices, ...JSON.parse(settings.class_prices) }; } catch {}
    try { if (settings.bank_details) bankDetails = { ...bankDetails, ...JSON.parse(settings.bank_details) }; } catch {}
    try { if (settings.homepage_advert) advert = { ...advert, ...JSON.parse(settings.homepage_advert) }; } catch {}
    let adverts = []; try { adverts = JSON.parse(settings.homepage_adverts || "[]"); } catch {}
    return json({ prices, contactNumber: settings.contact_number || "+27 62 987 4139", bankDetails, advert, adverts: adverts.filter(a => a.published).map(a => ({...a, imageUrl: "/api/adverts/" + a.imageKey})) });
  }

  const advertImage=path.match(/^\/api\/adverts\/([a-zA-Z0-9._-]+)$/);
  if(advertImage && method==="GET") { const row=await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key='homepage_adverts'").first(); let list=[];try{list=JSON.parse(row?.setting_value||"[]")}catch{}; if(!list.some(a=>a.imageKey===advertImage[1]))return json({error:"Advert not found."},404); const obj=await env.CARDS.get(advertImage[1]);if(!obj)return json({error:"Image not found."},404);const h=new Headers();obj.writeHttpMetadata(h);h.set("cache-control","public, max-age=300");h.set("x-content-type-options","nosniff");return new Response(obj.body,{headers:h}); }

  // TEMPORARY ADMIN PASSWORD RESET
  if (path === "/api/reset-admin" && method === "POST") {
    const data = await bodyJson(request);

    if (!env.ADMIN_RESET_KEY ||
        !constantTimeEqual(String(data.resetKey || ""), env.ADMIN_RESET_KEY)) {
      return json({ error: "Invalid reset key." }, 403);
    }

    if (!data.password || String(data.password).length < 12) {
      return json({ error: "Password must be at least 12 characters." }, 400);
    }

    const admin = await env.DB.prepare(
      "SELECT id FROM users WHERE username=? COLLATE NOCASE AND role='admin'"
    ).bind("JennyAdmin").first();

    if (!admin) {
      return json({ error: "Admin account not found." }, 404);
    }

    const passwordHash = await hashPassword(String(data.password));

    await env.DB.prepare(
      "UPDATE users SET password_hash=? WHERE id=? AND role='admin'"
    ).bind(passwordHash, admin.id).run();

    await env.DB.prepare(
      "DELETE FROM sessions WHERE user_id=?"
    ).bind(admin.id).run();

    return json({ message: "Admin password successfully reset." });
  }

  if (path === "/api/setup-admin" && method === "POST") {
    const data = await bodyJson(request);
    if (!env.ADMIN_SETUP_KEY || !constantTimeEqual(String(data.setupKey || ""), env.ADMIN_SETUP_KEY)) return json({ error: "Invalid setup key." }, 403);
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").first();
    if (count.n > 0) return json({ error: "An administrator already exists." }, 409);
    if (!data.fullName || !data.username || !data.password || String(data.password).length < 12) {
      return json({ error: "Provide fullName, username and a password of at least 12 characters." }, 400);
    }
    const passwordHash = await hashPassword(String(data.password));
    await env.DB.prepare("INSERT INTO users (id,full_name,username,password_hash,role,active) VALUES (?,?,?,?, 'admin',1)")
      .bind(id(), String(data.fullName).trim(), String(data.username).trim(), passwordHash).run();
    return json({ message: "Administrator created. Delete ADMIN_SETUP_KEY now." }, 201);
  }

  if (path === "/api/register" && method === "POST") {
    const data = await bodyJson(request);
    const fullName = String(data.fullName || "").trim();
    const username = String(data.username || "").trim();
    const password = String(data.password || "");
    const classCategory = String(data.classCategory || "");
    const legacyType = ({vegetarian:"veg", nonveg:"nonveg", combined:"both", festive:"both", diwali:"both"})[classCategory];
    if (fullName.length < 2 || fullName.length > 100 || !/^[a-zA-Z0-9._-]{3,30}$/.test(username) || password.length < 10 || password.length > 128 || !legacyType)
      return json({ error: "Enter your name, a valid username, a password of at least 10 characters, and a class." }, 400);
    try {
      await env.DB.prepare("INSERT INTO users (id,full_name,username,password_hash,role,class_type,class_category,active,approval_status) VALUES (?,?,?,?, 'student',?,?,0,'pending')")
        .bind(id(), fullName, username, await hashPassword(password), legacyType, classCategory).run();
    } catch (e) { return json({ error: "That username is already registered. Please choose another." }, 409); }
    return json({ message: "Registration submitted. La’Dream Kitchen must approve your account before you can sign in." }, 201);
  }

  if (path === "/api/login" && method === "POST") {
    const data = await bodyJson(request);
    const user = await env.DB.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").bind(String(data.username || "").trim()).first();
    if (user && user.approval_status === "pending") return json({ error: "Your registration is waiting for La’Dream Kitchen admin approval." }, 403);
    if (!user || !user.active || !(await verifyPassword(String(data.password || ""), user.password_hash))) {
      return json({ error: "Username or password is incorrect, or the account is inactive." }, 401);
    }
    if (user.role === "student") {
      const today = new Date().toISOString().slice(0, 10);
      if (user.starts_at && user.starts_at > today) {
        return json({ error: "Your account is not yet active. Please contact La'Dream Kitchen." }, 403);
      }
    }
    const token = b64(crypto.getRandomValues(new Uint8Array(32)));
    const tokenHash = await sha256(token);
    const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString().replace("T", " ").slice(0, 19);
    await env.DB.prepare("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)").bind(tokenHash, user.id, expires).run();
    return json({ user: safeUser(user) }, 200, { "set-cookie": setCookie(token) });
  }

  if (path === "/api/logout" && method === "POST") {
    const token = cookieValue(request, "lk_session");
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "set-cookie": "lk_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0" });
  }

  const user = await currentUser(request, env);
  if (path === "/api/me" && method === "GET") {
    if (!user) return json({ user: null });
    return json({ user: safeUser(user), expired: !!user.expired });
  }
  if (!user || user.expired) return json({ error: "Please sign in with an active account." }, 401);

  if (path === "/api/admin/settings" && method === "PUT") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const data = await bodyJson(request);
    const priceKeys = ["vegetarian", "nonveg", "combined", "festive", "diwali"];
    const prices = {};
    for (const key of priceKeys) {
      const value = Number(data.prices?.[key]);
      if (!Number.isFinite(value) || value < 0 || value > 100000) return json({ error: "Enter a valid monthly price for every class." }, 400);
      prices[key] = Math.round(value * 100) / 100;
    }
    const bank = data.bankDetails || {};
    const bankDetails = { bankName: String(bank.bankName || "").trim().slice(0,100), accountName: String(bank.accountName || "").trim().slice(0,120), accountNumber: String(bank.accountNumber || "").trim().slice(0,50), accountType: String(bank.accountType || "").trim().slice(0,60), branchCode: String(bank.branchCode || "").trim().slice(0,30), paymentReference: String(bank.paymentReference || "").trim().slice(0,100), paymentInstructions: String(bank.paymentInstructions || "").trim().slice(0,500) };
    const advert = { enabled: !!data.advert?.enabled, title: String(data.advert?.title || "").trim().slice(0,120), message: String(data.advert?.message || "").trim().slice(0,600) };
    const contactNumber = String(data.contactNumber || "+27 62 987 4139").trim().slice(0,40);
    const entries = [["class_prices", JSON.stringify(prices)], ["bank_details", JSON.stringify(bankDetails)], ["homepage_advert", JSON.stringify(advert)], ["contact_number", contactNumber]];
    for (const [key, value] of entries) await env.DB.prepare("INSERT INTO site_settings (setting_key,setting_value) VALUES (?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value").bind(key, value).run();
    return json({ message: "Website settings saved." });
  }

  if (path === "/api/admin/adverts" && method === "GET") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const row = await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key='homepage_adverts'").first();
    let adverts=[]; try { adverts=JSON.parse(row?.setting_value || "[]"); } catch {}
    return json({ adverts });
  }
  if (path === "/api/admin/adverts" && method === "POST") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const form=await request.formData(); const file=form.get("image");
    if (!file || typeof file !== "object" || !file.size) return json({error:"Choose an advert picture."},400);
    const allowed={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"};
    if (!allowed[file.type] || file.size>8*1024*1024) return json({error:"Use JPG, PNG, WEBP or GIF up to 8 MB."},400);
    const title=String(form.get("title")||"").trim().slice(0,120); if(!title) return json({error:"Advert heading is required."},400);
    const key=`advert-${id()}.${allowed[file.type]}`; await env.CARDS.put(key,file.stream(),{httpMetadata:{contentType:file.type}});
    const row=await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key='homepage_adverts'").first(); let list=[]; try{list=JSON.parse(row?.setting_value||"[]")}catch{}
    const advert={id:id(),title,message:String(form.get("message")||"").trim().slice(0,600),imageKey:key,published:true,createdAt:new Date().toISOString()}; list.unshift(advert);
    await env.DB.prepare("INSERT INTO site_settings(setting_key,setting_value) VALUES('homepage_adverts',?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value").bind(JSON.stringify(list)).run();
    return json({message:"Advert uploaded and published.",advert},201);
  }
  const advertMatch=path.match(/^\/api\/admin\/adverts\/([a-f0-9-]+)$/);
  if(advertMatch && ["PATCH","DELETE","PUT"].includes(method)){
    if(!requireAdmin(user)) return json({error:"Administrator access required."},403);
    const row=await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key='homepage_adverts'").first(); let list=[]; try{list=JSON.parse(row?.setting_value||"[]")}catch{}
    const index=list.findIndex(a=>a.id===advertMatch[1]); if(index<0)return json({error:"Advert not found."},404);
    if(method==="DELETE"){const [gone]=list.splice(index,1); if(gone.imageKey) await env.CARDS.delete(gone.imageKey);}
    else if(method==="PUT") { const form=await request.formData(); const file=form.get("image"); const allowed={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"}; if(!file||!allowed[file.type]||file.size>8*1024*1024)return json({error:"Use JPG, PNG, WEBP or GIF up to 8 MB."},400); const key=`advert-${id()}.${allowed[file.type]}`; await env.CARDS.put(key,file.stream(),{httpMetadata:{contentType:file.type}}); const old=list[index].imageKey; list[index].imageKey=key; if(old)await env.CARDS.delete(old); }
    else {const data=await bodyJson(request); if(typeof data.published==="boolean")list[index].published=data.published; if(data.title!==undefined)list[index].title=String(data.title).slice(0,120); if(data.message!==undefined)list[index].message=String(data.message).slice(0,600);}
    await env.DB.prepare("UPDATE site_settings SET setting_value=? WHERE setting_key='homepage_adverts'").bind(JSON.stringify(list)).run(); return json({message:"Advert updated."});
  }
  if (path === "/api/students" && method === "GET") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const rows = await env.DB.prepare("SELECT id,full_name,username,role,class_type,class_category,starts_at,expires_at,active,approval_status,created_at FROM users WHERE role='student' ORDER BY full_name").all();
    return json({ students: rows.results.map(safeUser) });
  }

  if (path === "/api/students" && method === "POST") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const data = await bodyJson(request);
    const classCategory = String(data.classCategory || data.classType || "");
    const legacyType = ({vegetarian:"veg", nonveg:"nonveg", combined:"both", festive:"both", diwali:"both"})[classCategory];
    if (!data.fullName || !data.username || !data.password || !legacyType ||
        !data.expiresAt || String(data.password).length < 10) {
      return json({ error: "Complete all fields. Student passwords must be at least 10 characters." }, 400);
    }
    const studentId = id();
    try {
      await env.DB.prepare(`INSERT INTO users (id,full_name,username,password_hash,role,class_type,class_category,starts_at,expires_at,active)
        VALUES (?,?,?,?, 'student',?,?,?,?,1)`)
        .bind(studentId, String(data.fullName).trim(), String(data.username).trim(), await hashPassword(String(data.password)),
          legacyType, classCategory, data.startsAt || new Date().toISOString().slice(0,10), data.expiresAt).run();
    } catch (e) {
      return json({ error: "Could not create student. The username may already be in use." }, 409);
    }
    return json({ message: "Student account created.", id: studentId }, 201);
  }

  const studentMatch = path.match(/^\/api\/students\/([a-f0-9-]+)$/);
  if (studentMatch && method === "PATCH") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const data = await bodyJson(request);
    const student = await env.DB.prepare("SELECT id FROM users WHERE id=? AND role='student'").bind(studentMatch[1]).first();
    if (!student) return json({ error: "Student not found." }, 404);
    const allowedClass = !data.classType || ["veg","nonveg","both"].includes(data.classType);
    if (!allowedClass) return json({ error: "Invalid class type." }, 400);
    await env.DB.prepare(`UPDATE users SET
      full_name=COALESCE(?,full_name), username=COALESCE(?,username), starts_at=COALESCE(?,starts_at), expires_at=COALESCE(?,expires_at),
      class_type=COALESCE(?,class_type), class_category=COALESCE(?,class_category),
      active=COALESCE(?,active), approval_status=COALESCE(?,approval_status)
      WHERE id=? AND role='student'`)
      .bind(data.fullName ? String(data.fullName).trim() : null, data.username ? String(data.username).trim() : null, data.startsAt || null, data.expiresAt || null, data.classType || null, data.classCategory || null,
        typeof data.active === "boolean" ? (data.active ? 1 : 0) : null,
        ["approved","rejected"].includes(data.approvalStatus) ? data.approvalStatus : null, studentMatch[1]).run();
    return json({ message: "Student updated." });
  }

  const monthAccessMatch = path.match(/^\/api\/students\/([a-f0-9-]+)\/month-access$/);
  if (monthAccessMatch && method === "GET") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const student = await env.DB.prepare("SELECT id FROM users WHERE id=? AND role='student'").bind(monthAccessMatch[1]).first();
    if (!student) return json({ error: "Student not found." }, 404);
    const rows = await env.DB.prepare("SELECT month_key FROM student_month_access WHERE student_id=? ORDER BY month_key").bind(student.id).all();
    return json({ months: rows.results.map(r => r.month_key) });
  }
  if (monthAccessMatch && method === "PUT") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const student = await env.DB.prepare("SELECT id FROM users WHERE id=? AND role='student'").bind(monthAccessMatch[1]).first();
    if (!student) return json({ error: "Student not found." }, 404);
    const data = await bodyJson(request);
    const months = Array.isArray(data.months) ? [...new Set(data.months.map(String))] : null;
    if (!months || months.some(m => !/^\\d{4}-(0[1-9]|1[0-2])$/.test(m)) || months.length > 60)
      return json({ error: "Choose valid months in YYYY-MM format." }, 400);
    await env.DB.prepare("DELETE FROM student_month_access WHERE student_id=?").bind(student.id).run();
    for (const month of months) {
      await env.DB.prepare("INSERT INTO student_month_access (student_id,month_key) VALUES (?,?)").bind(student.id, month).run();
    }
    return json({ message: "Monthly lesson access updated.", months });
  }

  if (path === "/api/lessons" && method === "GET") {
    const rows = requireAdmin(user)
      ? await env.DB.prepare("SELECT id,title,category,class_category,description,recipe_text,video_url,card_key,published,month_key,created_at FROM lessons ORDER BY month_key DESC, created_at DESC").all()
      : await env.DB.prepare(`SELECT id,title,category,class_category,description,recipe_text,video_url,card_key,published,month_key,created_at
          FROM lessons
          WHERE published=1
            AND (class_category=? OR (?='combined' AND class_category IN ('vegetarian','nonveg','combined'))
                 OR (class_category='' AND (category=? OR category='both' OR ?='both')))
            AND (month_key IS NULL OR month_key IN (SELECT month_key FROM student_month_access WHERE student_id=?))
          ORDER BY month_key DESC, created_at DESC`).bind(user.class_category || '', user.class_category || '', user.class_type, user.class_type, user.id).all();
    return json({ lessons: rows.results });
  }

  if (path === "/api/lessons" && method === "POST") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const form = await request.formData();
    const title = String(form.get("title") || "").trim();
    const category = String(form.get("category") || "");
    const classCategory = String(form.get("classCategory") || category);
    const monthKey = String(form.get("monthKey") || "");
    const categoryMap = ({vegetarian:"veg",nonveg:"nonveg",combined:"both",festive:"both",diwali:"both"});
    const lessonCategory = categoryMap[classCategory] || category;
    if (!title || !["veg","nonveg","both"].includes(lessonCategory) || !/^\\d{4}-(0[1-9]|1[0-2])$/.test(monthKey))
      return json({ error: "A title, valid class category and lesson month are required." }, 400);
    const videoUrl = String(form.get("videoUrl") || "").trim();
    if (videoUrl) {
      try {
        const parsedVideoUrl = new URL(videoUrl);
        if (!["http:", "https:"].includes(parsedVideoUrl.protocol)) throw new Error("Invalid protocol");
      } catch {
        return json({ error: "Video URL must be a valid http or https link." }, 400);
      }
    }
    let cardKey = null;
    const card = form.get("card");
    if (card && typeof card === "object" && card.size > 0) {
      if (!card.type.startsWith("image/") || card.size > 8 * 1024 * 1024) return json({ error: "Recipe card must be an image no larger than 8 MB." }, 400);
      cardKey = `${id()}-${String(card.name || "recipe-card").replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      await env.CARDS.put(cardKey, card.stream(), { httpMetadata: { contentType: card.type } });
    }
    const lessonId = id();
    await env.DB.prepare(`INSERT INTO lessons (id,title,category,class_category,month_key,description,recipe_text,video_url,card_key,published)
      VALUES (?,?,?,?,?,?,?,?,?,1)`)
      .bind(lessonId, title, lessonCategory, classCategory, monthKey, String(form.get("description") || ""), String(form.get("recipeText") || ""),
        videoUrl, cardKey).run();
    return json({ message: "Lesson published.", id: lessonId }, 201);
  }

  const lessonMatch = path.match(/^\/api\/lessons\/([a-f0-9-]+)$/);
  if (lessonMatch && method === "PATCH") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const data=await bodyJson(request); const existing=await env.DB.prepare("SELECT id FROM lessons WHERE id=?").bind(lessonMatch[1]).first(); if(!existing)return json({error:"Lesson not found."},404);
    const category=String(data.classCategory||""); const mapped=({vegetarian:"veg",nonveg:"nonveg",combined:"both",festive:"both",diwali:"both"})[category];
    if(data.classCategory && !mapped)return json({error:"Invalid class category."},400);
    await env.DB.prepare("UPDATE lessons SET title=COALESCE(?,title),description=COALESCE(?,description),recipe_text=COALESCE(?,recipe_text),video_url=COALESCE(?,video_url),month_key=COALESCE(?,month_key),class_category=COALESCE(?,class_category),category=COALESCE(?,category),updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(data.title??null,data.description??null,data.recipeText??null,data.videoUrl??null,data.monthKey??null,category||null,mapped||null,lessonMatch[1]).run(); return json({message:"Lesson updated."});
  }
  if (lessonMatch && method === "DELETE") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const lesson = await env.DB.prepare("SELECT card_key FROM lessons WHERE id=?").bind(lessonMatch[1]).first();
    if (lesson?.card_key) await env.CARDS.delete(lesson.card_key);
    await env.DB.prepare("DELETE FROM lessons WHERE id=?").bind(lessonMatch[1]).run();
    return json({ message: "Lesson deleted." });
  }

  const cardMatch = path.match(/^\/api\/cards\/([a-zA-Z0-9._-]+)$/);
  if (cardMatch && method === "GET") {
    const lesson = await env.DB.prepare("SELECT id FROM lessons WHERE card_key=? AND published=1").bind(cardMatch[1]).first();
    if (!lesson) return json({ error: "Recipe card not found." }, 404);
    const object = await env.CARDS.get(cardMatch[1]);
    if (!object) return json({ error: "Recipe card not found." }, 404);
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("cache-control", "private, no-store");
    headers.set("content-disposition", "inline");
    headers.set("x-content-type-options", "nosniff");
    return new Response(object.body, { headers });
  }

  return json({ error: "Not found." }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Serve the advert manager through both clean and .html paths. This avoids
    // asset-route differences between Cloudflare deployments and old bookmarks.
    if (request.method === "GET" &&
        (url.pathname === "/admin-adverts" || url.pathname === "/admin-adverts/")) {
      const target = new URL("/admin-adverts.html", url.origin);
      return env.ASSETS.fetch(new Request(target, request));
    }
    if (url.pathname.startsWith("/api/")) {
      try { return await handleApi(request, env); }
      catch (error) {
        console.error("API error:", error);
        return json({ error: "A server error occurred. Please try again." }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
