import { Request, Response, NextFunction, Router } from "express";
import { z } from "zod";
import { prisma } from "./db";
import {
  generateBearerToken,
  hashPassword,
  verifyPassword,
} from "../lib/auth-crypto";
import { getCityMeta, normalizeCity } from "../lib/geo";
import { normalizeDiet, parseAllergens } from "../lib/guardrails";
import { AuthenticatedUser, toAuthenticatedUser } from "./commerce";
import { ensureSeeded } from "./seed";

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  bearerToken?: string;
}

export async function authenticateBearerToken(
  token: string
): Promise<AuthenticatedUser | null> {
  if (!token) return null;
  const authToken = await prisma.authToken.findUnique({
    where: { token },
    include: { user: true },
  });
  if (!authToken) return null;
  if (authToken.expiresAt && authToken.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return toAuthenticatedUser(authToken.user);
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === "string" && queryToken.trim()) {
    return queryToken.trim();
  }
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

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80),
  address: z.string().min(3).max(200).optional(),
  city: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg", "non-veg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const profileUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  address: z.string().min(3).max(200).optional(),
  city: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg", "non-veg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

const evalTokenSchema = z.object({
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().int().min(1).max(100000).optional(),
  name: z.string().optional(),
  address: z.string().optional(),
});

export function createAuthRouter(): Router {
  const router = Router();

  router.post("/auth/signup", async (req, res) => {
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

    const token = generateBearerToken();
    await prisma.authToken.create({
      data: { token, userId: user.id },
    });

    res.status(201).json({
      token,
      user: toAuthenticatedUser(user),
    });
  });

  router.post("/auth/login", async (req, res) => {
    await ensureSeeded();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: "INVALID_CREDENTIALS", message: "Invalid email or password." });
      return;
    }

    const token = generateBearerToken();
    await prisma.authToken.create({
      data: { token, userId: user.id },
    });

    res.json({
      token,
      user: toAuthenticatedUser(user),
    });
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

    const data = parsed.data;
    const nextCity = data.city ? normalizeCity(data.city) : req.user!.city;
    const cityMeta = getCityMeta(nextCity);
    const cityChanged = nextCity !== req.user!.city;

    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(data.name ? { name: data.name.trim() } : {}),
        ...(data.address ? { address: data.address.trim() } : cityChanged ? { address: cityMeta.defaultAddress } : {}),
        ...(data.city ? { city: nextCity, lat: cityMeta.lat, lng: cityMeta.lng } : {}),
        ...(data.diet ? { diet: normalizeDiet(data.diet) } : {}),
        ...(data.allergens ? { allergens: JSON.stringify(parseAllergens(data.allergens)) } : {}),
        ...(data.defaultBudget !== undefined ? { defaultBudget: data.defaultBudget } : {}),
      },
    });

    res.json({ user: toAuthenticatedUser(updated) });
  });

  // Required automated evaluation contract:
  // POST /api/eval/token -> {"diet": "...", "allergens": [...], "city": "...", "budget": 500}
  // creates a fresh user with that profile and returns {"token": "..."}
  router.post("/eval/token", async (req, res) => {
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
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const user = await prisma.user.create({
      data: {
        email: `eval_${suffix}@twiggy.local`,
        passwordHash: hashPassword(`eval_${suffix}`),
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

    const token = generateBearerToken();
    await prisma.authToken.create({
      data: { token, userId: user.id },
    });

    res.status(200).json({
      token,
      user: toAuthenticatedUser(user),
    });
  });

  return router;
}
