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
    SELECT u.id, u.full_name, u.username, u.role, u.class_type, u.class_category, u.starts_at, u.expires_at, u.active,
           s.expires_at AS session_expires
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at > datetime('now')
  `).bind(tokenHash).first();
  if (!row || !row.active) return null;
  if (row.role === "student") {
    const today = new Date().toISOString().slice(0, 10);
    if ((row.starts_at && row.starts_at > today) || (row.expires_at && row.expires_at < today)) return { ...row, expired: true };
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
    classType: row.class_type, classCategory: row.class_category || ({veg:"vegetarian",nonveg:"nonveg",both:"combined"}[row.class_type] || "vegetarian"), startsAt: row.starts_at, expiresAt: row.expires_at,
    active: !!row.active
  };
}
async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/health" && method === "GET") return json({ ok: true, service: "La'Dream Kitchen Online Classes" });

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

  if (path === "/api/login" && method === "POST") {
    const data = await bodyJson(request);
    const user = await env.DB.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").bind(String(data.username || "").trim()).first();
    if (!user || !user.active || !(await verifyPassword(String(data.password || ""), user.password_hash))) {
      return json({ error: "Username or password is incorrect, or the account is inactive." }, 401);
    }
    if (user.role === "student") {
      const today = new Date().toISOString().slice(0, 10);
      if ((user.starts_at && user.starts_at > today) || (user.expires_at && user.expires_at < today)) {
        return json({ error: "Your account is not currently active. Please contact La'Dream Kitchen." }, 403);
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


  if (path === "/api/students" && method === "GET") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const rows = await env.DB.prepare("SELECT id,full_name,username,role,class_type,class_category,starts_at,expires_at,active,created_at FROM users WHERE role='student' ORDER BY full_name").all();
    return json({ students: rows.results.map(safeUser) });
  }

  if (path === "/api/students" && method === "POST") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const data = await bodyJson(request);
    const classCategory = String(data.classCategory || "vegetarian");
    const legacyType = ({vegetarian:"veg",nonveg:"nonveg",combined:"both",festive:"both",diwali:"both"})[classCategory];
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
    const student = await env.DB.prepare("SELECT id,class_type,class_category FROM users WHERE id=? AND role='student'").bind(studentMatch[1]).first();
    if (!student) return json({ error: "Student not found." }, 404);
    const updates = [];
    const values = [];
    if (data.fullName !== undefined) { if (!String(data.fullName).trim()) return json({error:"Name cannot be blank."},400); updates.push("full_name=?"); values.push(String(data.fullName).trim()); }
    if (data.username !== undefined) { if (!String(data.username).trim()) return json({error:"Username cannot be blank."},400); updates.push("username=?"); values.push(String(data.username).trim()); }
    if (data.password !== undefined && data.password !== "") { if (String(data.password).length < 10) return json({error:"Password must be at least 10 characters."},400); updates.push("password_hash=?"); values.push(await hashPassword(String(data.password))); }
    if (data.classCategory !== undefined) {
      const legacy = ({vegetarian:"veg",nonveg:"nonveg",combined:"both",festive:"both",diwali:"both"})[data.classCategory];
      if (!legacy) return json({error:"Invalid class category."},400);
      updates.push("class_category=?"); values.push(data.classCategory);
      updates.push("class_type=?"); values.push(legacy);
    }
    for (const [key,col] of [["startsAt","starts_at"],["expiresAt","expires_at"]]) {
      if (data[key] !== undefined) { if (data[key] && !/^\d{4}-\d{2}-\d{2}$/.test(data[key])) return json({error:"Dates must use YYYY-MM-DD."},400); updates.push(`${col}=?`); values.push(data[key] || null); }
    }
    if (typeof data.active === "boolean") { updates.push("active=?"); values.push(data.active ? 1 : 0); }
    if (updates.length) {
      values.push(studentMatch[1]);
      try { await env.DB.prepare(`UPDATE users SET ${updates.join(",")} WHERE id=? AND role='student'`).bind(...values).run(); }
      catch (e) { return json({error:"Could not update student. The username may already be in use."},409); }
    }
    return json({ message: "Student updated." });
  }

  if (studentMatch && method === "DELETE") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    await env.DB.prepare("DELETE FROM users WHERE id=? AND role='student'").bind(studentMatch[1]).run();
    return json({ message: "Student deleted." });
  }


  if (path === "/api/lessons" && method === "GET") {
    const rows = requireAdmin(user)
      ? await env.DB.prepare("SELECT id,title,category,class_category,description,recipe_text,video_url,card_key,published,created_at FROM lessons ORDER BY created_at DESC").all()
      : await env.DB.prepare(`SELECT id,title,category,class_category,description,recipe_text,video_url,card_key,published,created_at
          FROM lessons WHERE published=1 AND (
            class_category=? OR
            (?='combined' AND class_category IN ('vegetarian','nonveg','combined')) OR
            (class_category='' AND (?='vegetarian' AND category='veg')) OR
            (class_category='' AND (?='nonveg' AND category='nonveg')) OR
            (class_category='' AND ?='combined')
          ) ORDER BY created_at DESC`)
          .bind(user.class_category || ({veg:"vegetarian",nonveg:"nonveg",both:"combined"}[user.class_type] || "vegetarian"),
            user.class_category || "", user.class_category || "", user.class_category || "", user.class_category || "").all();
    return json({ lessons: rows.results });
  }

  if (path === "/api/lessons" && method === "POST") {
    if (!requireAdmin(user)) return json({ error: "Administrator access required." }, 403);
    const form = await request.formData();
    const title = String(form.get("title") || "").trim();
    const classCategory = String(form.get("classCategory") || "vegetarian");
    const legacyCategory = ({vegetarian:"veg",nonveg:"nonveg",combined:"veg",festive:"veg",diwali:"veg"})[classCategory];
    if (!title || !legacyCategory) return json({ error: "A title and valid lesson category are required." }, 400);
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
    await env.DB.prepare(`INSERT INTO lessons (id,title,category,class_category,description,recipe_text,video_url,card_key,published)
      VALUES (?,?,?,?,?,?,?,?,1)`)
      .bind(lessonId, title, legacyCategory, classCategory, String(form.get("description") || ""), String(form.get("recipeText") || ""),
        videoUrl, cardKey).run();
    return json({ message: "Lesson published.", id: lessonId }, 201);
  }

  const lessonMatch = path.match(/^\/api\/lessons\/([a-f0-9-]+)$/);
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
