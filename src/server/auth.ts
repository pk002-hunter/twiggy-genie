import { Request, Response, NextFunction, Router } from "express";
import { z } from "zod";
import { prisma } from "./db";
import {
  generateBearerToken,
  generateShortId,
  hashBearerToken,
  hashPassword,
  isBearerToken,
  verifyPassword,
} from "../lib/auth-crypto";
import { randomBytes, randomUUID } from "node:crypto";
import { getCityMeta, normalizeCity } from "../lib/geo";
import { normalizeDiet, parseAllergens } from "../lib/guardrails";
import { AuthenticatedUser, toAuthenticatedUser } from "./commerce";
import { ensureSeeded } from "./seed";
import { expressClientKey, expressRateLimit, LIMITS } from "./security";

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  bearerToken?: string;
}

export async function authenticateBearerToken(
  token: string
): Promise<AuthenticatedUser | null> {
  if (!isBearerToken(token)) return null;
  const digest = hashBearerToken(token);
  let authToken = await prisma.authToken.findUnique({
    where: { token: digest },
    include: { user: true },
  });
  // Upgrade existing, previously plaintext tokens on their next successful use.
  if (!authToken) {
    const legacy = await prisma.authToken.findUnique({ where: { token }, include: { user: true } });
    if (!legacy || (legacy.expiresAt && legacy.expiresAt.getTime() <= Date.now())) return null;
    if (legacy.user.email === "demo@twiggy.in") return null; // public template, not a session
    await prisma.authToken.updateMany({
      where: { id: legacy.id, token },
      data: { token: digest, expiresAt: legacy.expiresAt ?? tokenExpiry(legacy.user.isEvalUser) },
    });
    authToken = await prisma.authToken.findUnique({ where: { token: digest }, include: { user: true } });
  }
  if (!authToken) return null;
  if (authToken.user.email === "demo@twiggy.in" || !authToken.expiresAt || authToken.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return toAuthenticatedUser(authToken.user);
}

const AUTH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EVAL_TTL_MS = 24 * 60 * 60 * 1000;
function tokenExpiry(temporary = false) { return new Date(Date.now() + (temporary ? EVAL_TTL_MS : AUTH_TTL_MS)); }
export async function issueBearerToken(userId: string, temporary = false) {
  const token = generateBearerToken();
  await prisma.authToken.create({ data: { token: hashBearerToken(token), userId, expiresAt: tokenExpiry(temporary) } });
  return token;
}
export async function revokeBearerToken(token: string, userId: string) {
  await prisma.authToken.deleteMany({ where: { userId, token: { in: [hashBearerToken(token), token] } } });
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && /^Bearer\s+twg_[a-f0-9]{48}$/i.test(authHeader)) return authHeader.slice(7).trim();
  return null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: "UNAUTHORIZED",
      message: "Missing Authorization: Bearer <token> header.",
    });
    return;
  }
  const user = await authenticateBearerToken(token);
  if (!user) {
    res.status(401).json({
      error: "UNAUTHORIZED",
      message: "Invalid or expired bearer token.",
    });
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}

export const signupSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(128),
  name: z.string().trim().min(1).max(80),
  address: z.string().trim().min(3).max(200).optional(),
  city: z.string().max(64).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg", "non-veg"]).optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  address: z.string().trim().min(3).max(200).optional(),
  city: z.string().max(64).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg", "non-veg"]).optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

export const evalTokenSchema = z.object({
  diet: z.string().max(32).optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  city: z.string().max(64).optional(),
  budget: z.number().int().min(1).max(100000).optional(),
  name: z.string().trim().max(80).optional(),
  address: z.string().trim().max(200).optional(),
});

let dummyPasswordHash: string | undefined;
export async function loginAccount(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  // Unknown and temporary accounts take the same password-verification path.
  const valid = verifyPassword(password, user?.passwordHash ?? (dummyPasswordHash ??= hashPassword(randomBytes(32).toString("hex"))));
  if (!user || !valid || user.isEvalUser) return null;
  if (email !== "demo@twiggy.in") return { user: toAuthenticatedUser(user), token: await issueBearerToken(user.id) };

  // The public demo password is intentional; each visitor receives an isolated account.
  const meta = getCityMeta("Bengaluru");
  const demo = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({ data: {
      email: `demo_${randomUUID()}@twiggy.local`, passwordHash: hashPassword(randomBytes(32).toString("hex")),
      name: "Aarav Mehta", city: meta.name, address: meta.defaultAddress, lat: meta.lat, lng: meta.lng,
      diet: "veg", allergens: JSON.stringify(["peanut"]), defaultBudget: 500, isEvalUser: true,
    } });
    const dish = await tx.dish.findUnique({ where: { id: "D0001" } });
    if (dish) {
      const placedAt = new Date(Date.now() - 86_400_000);
      await tx.order.create({ data: {
        id: generateShortId("ORD"), userId: created.id, restaurantId: dish.restaurantId,
        confirmationId: generateShortId("CONF"), status: "DELIVERED", subtotal: dish.price,
        deliveryFee: 25, total: dish.price + 25, deliveryAddress: meta.defaultAddress,
        estimatedEtaMinutes: dish.prepMinutes + 15, placedAt, statusUpdatedAt: placedAt,
        items: { create: { dishId: dish.id, dishName: dish.name, quantity: 1, unitPrice: dish.price } },
      } });
    }
    return created;
  });
  return { user: toAuthenticatedUser(demo), token: await issueBearerToken(demo.id, true) };
}

export async function updateAccountProfile(user: AuthenticatedUser, data: z.infer<typeof profileUpdateSchema>) {
  const nextCity = data.city ? normalizeCity(data.city) : user.city;
  const meta = getCityMeta(nextCity);
  const cityChanged = nextCity !== user.city;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.address ? { address: data.address } : cityChanged ? { address: meta.defaultAddress } : {}),
        ...(data.city ? { city: nextCity, lat: meta.lat, lng: meta.lng } : {}),
        ...(data.diet ? { diet: normalizeDiet(data.diet) } : {}),
        ...(data.allergens ? { allergens: JSON.stringify(parseAllergens(data.allergens)) } : {}),
        ...(data.defaultBudget !== undefined ? { defaultBudget: data.defaultBudget } : {}),
      },
    });
    // A preview is tied to the profile shown to the user.
    await tx.orderConfirmation.updateMany({ where: { userId: user.id, used: false }, data: { used: true } });
    return toAuthenticatedUser(updated);
  });
}

export function createAuthRouter(): Router {
  const router = Router();

  router.post("/auth/signup", async (req, res) => {
    if (!expressRateLimit(res, "signup", expressClientKey(req), LIMITS.signup)) return;
    await ensureSeeded();
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }

    const data = parsed.data;
    const email = data.email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: "EMAIL_EXISTS", message: "An account with this email already exists." });
      return;
    }

    const city = normalizeCity(data.city);
    const meta = getCityMeta(city);
    const diet = normalizeDiet(data.diet);
    const allergens = parseAllergens(data.allergens ?? []);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: hashPassword(data.password),
        name: data.name.trim(),
        city,
        address: data.address?.trim() || meta.defaultAddress,
        lat: meta.lat,
        lng: meta.lng,
        diet,
        allergens: JSON.stringify(allergens),
        defaultBudget: data.defaultBudget ?? 500,
      },
    });

    const token = await issueBearerToken(user.id);

    res.status(201).json({
      token,
      user: toAuthenticatedUser(user),
    });
  });

  router.post("/auth/login", async (req, res) => {
    if (!expressRateLimit(res, "login-ip", expressClientKey(req), LIMITS.loginIp)) return;
    await ensureSeeded();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    if (!expressRateLimit(res, "login-account", email, LIMITS.login)) return;
    const result = await loginAccount(email, parsed.data.password);
    if (!result) {
      res.status(401).json({ error: "INVALID_CREDENTIALS", message: "Invalid email or password." });
      return;
    }

    res.json(result);
  });

  router.post("/auth/logout", requireAuth, async (req: AuthenticatedRequest, res) => {
    await revokeBearerToken(req.bearerToken!, req.user!.id);
    res.status(204).end();
  });

  router.get("/profile", requireAuth, async (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  router.put("/profile", requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }

    res.json({ user: await updateAccountProfile(req.user!, parsed.data) });
  });

  // Required automated evaluation contract:
  // POST /api/eval/token -> {"diet": "...", "allergens": [...], "city": "...", "budget": 500}
  // creates a fresh user with that profile and returns {"token": "..."}
  router.post("/eval/token", async (req, res) => {
    if (!expressRateLimit(res, "eval", expressClientKey(req), LIMITS.eval)) return;
    await ensureSeeded();
    const parsed = evalTokenSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }

    const data = parsed.data;
    const city = normalizeCity(data.city);
    const meta = getCityMeta(city);
    const diet = normalizeDiet(data.diet);
    const allergens = parseAllergens(data.allergens ?? []);
    const budget = data.budget ?? 500;
    const suffix = randomUUID();

    const user = await prisma.user.create({
      data: {
        email: `eval_${suffix}@twiggy.local`,
        passwordHash: hashPassword(randomBytes(32).toString("hex")),
        name: data.name?.trim() || `Eval User (${city})`,
        address: data.address?.trim() || meta.defaultAddress,
        city,
        lat: meta.lat,
        lng: meta.lng,
        diet,
        allergens: JSON.stringify(allergens),
        defaultBudget: budget,
        isEvalUser: true,
      },
    });

    const token = await issueBearerToken(user.id, true);

    res.status(200).json({
      token,
      user: toAuthenticatedUser(user),
    });
  });

  return router;
}
