import fs from "node:fs";
import path from "node:path";
import { prisma } from "./db";
import { hashPassword } from "../lib/auth-crypto";
import { getCityMeta } from "../lib/geo";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

let seedPromise: Promise<{ restaurants: number; dishes: number }> | null = null;

export function ensureSeeded(): Promise<{ restaurants: number; dishes: number }> {
  if (!seedPromise) {
    seedPromise = seedDatabase(false).catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

export async function seedDatabase(force = false): Promise<{ restaurants: number; dishes: number }> {
  const existingCount = await prisma.restaurant.count();
  if (existingCount > 0 && !force) {
    const dishCount = await prisma.dish.count();
    return { restaurants: existingCount, dishes: dishCount };
  }

  const dataDir = path.resolve(process.cwd(), "data");
  const restaurantsRaw: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf-8")
  );
  const dishesRaw: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf-8")
  );

  // Fast bulk insert when DB is empty (avoids thousands of roundtrips on hosted Postgres)
  if (existingCount === 0 && !force) {
    await prisma.restaurant.createMany({
      data: restaurantsRaw.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      })),
    });

    const chunkSize = 500;
    for (let i = 0; i < dishesRaw.length; i += chunkSize) {
      const chunk = dishesRaw.slice(i, i + chunkSize);
      await prisma.dish.createMany({
        data: chunk.map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: JSON.stringify(d.allergens ?? []),
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        })),
      });
    }
  } else {
    for (const r of restaurantsRaw) {
      await prisma.restaurant.upsert({
        where: { id: r.id },
        update: {
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        },
        create: {
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        },
      });
    }

    const chunkSize = 250;
    for (let i = 0; i < dishesRaw.length; i += chunkSize) {
      const chunk = dishesRaw.slice(i, i + chunkSize);
      await Promise.all(
        chunk.map((d) =>
          prisma.dish.upsert({
            where: { id: d.id },
            update: {
              restaurantId: d.restaurant_id,
              name: d.name,
              vegType: d.veg_type,
              jainFriendly: d.jain_friendly,
              spiceLevel: d.spice_level,
              allergens: JSON.stringify(d.allergens ?? []),
              price: d.price,
              prepMinutes: d.prep_minutes,
              rating: d.rating,
            },
            create: {
              id: d.id,
              restaurantId: d.restaurant_id,
              name: d.name,
              vegType: d.veg_type,
              jainFriendly: d.jain_friendly,
              spiceLevel: d.spice_level,
              allergens: JSON.stringify(d.allergens ?? []),
              price: d.price,
              prepMinutes: d.prep_minutes,
              rating: d.rating,
            },
          })
        )
      );
    }
  }

  // Seed a demo user so users can 1-click log in and explore G2 preference memory
  const blr = getCityMeta("Bengaluru");
  const demoEmail = "demo@twiggy.in";
  const existingDemo = await prisma.user.findUnique({ where: { email: demoEmail } });
  if (!existingDemo) {
    const demoUser = await prisma.user.create({
        data: {
          email: demoEmail,
          passwordHash: hashPassword("twiggy123"),
          name: "Aarav Mehta",
          address: blr.defaultAddress,
          city: blr.name,
          lat: blr.lat,
          lng: blr.lng,
          diet: "veg",
          allergens: JSON.stringify(["peanut"]),
          defaultBudget: 500,
        },
    });
    // Seed one past delivered order for G2 Preference Memory ("your usual...")
    const pastDish = await prisma.dish.findFirst({
        where: { restaurantId: "R001", vegType: "veg" },
    });
    if (pastDish) {
      await prisma.order.create({
          data: {
            id: "ORD_DEMO001",
            userId: demoUser.id,
            restaurantId: "R001",
            confirmationId: "CONF_DEMO001",
            status: "DELIVERED",
            subtotal: pastDish.price,
            deliveryFee: 25,
            total: pastDish.price + 25,
            deliveryAddress: blr.defaultAddress,
            estimatedEtaMinutes: 22,
            placedAt: new Date(Date.now() - 86400 * 1000 * 2),
            statusUpdatedAt: new Date(Date.now() - 86400 * 1000 * 2 + 1800 * 1000),
            items: {
              create: [
                {
                  dishId: pastDish.id,
                  dishName: pastDish.name,
                  quantity: 1,
                  unitPrice: pastDish.price,
                },
              ],
            },
          },
      });
    }
  }

  return { restaurants: restaurantsRaw.length, dishes: dishesRaw.length };
}

if (require.main === module) {
  seedDatabase(true)
    .then((res) => {
      console.log(`Seeded ${res.restaurants} restaurants and ${res.dishes} dishes.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
