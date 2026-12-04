import { describe, expect, it } from "vitest";
import {
  PRODUCT_CATEGORY_ROUTES,
  SUGGESTED_CATEGORY_NAMES,
  categoryRouteDescription,
  normalizeCategoryName,
  planCategoryRouteSeeding,
  planCategoryShelfPlacement,
  resolveCategoryRoute,
  resolveCategoryRouteAsset,
  type RoutableShelf,
} from "../lib/product-category-routing";
import { SHELF_FIXTURES } from "../lib/digital-twin/spatial-plan";
import {
  getAssetEntry,
  isValidProductAssetKey,
} from "../lib/digital-twin/asset-manifest";

function makeShelf(options: {
  id: string;
  shelfCode: string;
  departmentCode: string;
  positionCount: number;
  occupiedSlots?: number[];
}): RoutableShelf {
  const occupied = new Set(options.occupiedSlots ?? []);
  return {
    id: options.id,
    shelfCode: options.shelfCode,
    department: {
      id: `dept-${options.departmentCode}`,
      code: options.departmentCode,
    },
    positions: Array.from({ length: options.positionCount }, (_, index) => ({
      id: `${options.id}-pos-${index}`,
      slotIndex: index,
      product: occupied.has(index) ? { id: `product-${index}` } : null,
      quantity: occupied.has(index) ? 10 : 0,
    })),
  };
}

describe("Product category routing — 18 shelf-aligned routes", () => {
  it("defines 18 unique categories, shelves, and default shapes", () => {
    expect(PRODUCT_CATEGORY_ROUTES).toHaveLength(18);
    expect(SUGGESTED_CATEGORY_NAMES).toEqual(
      PRODUCT_CATEGORY_ROUTES.map((route) => route.category),
    );
    expect(
      new Set(PRODUCT_CATEGORY_ROUTES.map((route) => route.category)).size,
    ).toBe(18);
    expect(
      new Set(PRODUCT_CATEGORY_ROUTES.map((route) => route.shelfCode)).size,
    ).toBe(18);
    expect(
      new Set(PRODUCT_CATEGORY_ROUTES.map((route) => route.defaultAssetKey))
        .size,
    ).toBe(18);
    expect(
      new Set(PRODUCT_CATEGORY_ROUTES.map((route) => route.shelfCode)),
    ).toEqual(new Set(SHELF_FIXTURES.map((fixture) => fixture.code)));
  });

  it("maps every route to a real shelf in the matching department", () => {
    for (const route of PRODUCT_CATEGORY_ROUTES) {
      const shelf = SHELF_FIXTURES.find(
        (fixture) => fixture.code === route.shelfCode,
      );
      expect(shelf, `Missing shelf fixture ${route.shelfCode}`).toBeDefined();
      expect(shelf?.departmentCode, route.category).toBe(route.departmentCode);
    }
  });

  it("uses valid product shapes whose department matches the route", () => {
    for (const route of PRODUCT_CATEGORY_ROUTES) {
      const defaultEntry = getAssetEntry(route.defaultAssetKey);
      expect(
        isValidProductAssetKey(route.defaultAssetKey),
        `Invalid default shape ${route.defaultAssetKey}`,
      ).toBe(true);
      expect(defaultEntry, route.defaultAssetKey).toBeDefined();
      expect(defaultEntry?.departmentCode, route.category).toBe(
        route.departmentCode,
      );

      for (const rule of route.nameRules) {
        const ruleEntry = getAssetEntry(rule.assetKey);
        expect(
          isValidProductAssetKey(rule.assetKey),
          `Invalid name-rule shape ${rule.assetKey}`,
        ).toBe(true);
        expect(ruleEntry, rule.assetKey).toBeDefined();
        expect(ruleEntry?.departmentCode, `${route.category}: ${rule.label}`).toBe(
          route.departmentCode,
        );
      }
    }
  });

  it("resolves canonical names and aliases case-insensitively", () => {
    for (const route of PRODUCT_CATEGORY_ROUTES) {
      expect(resolveCategoryRoute(route.category)).toBe(route);
      expect(resolveCategoryRoute(route.category.toUpperCase())).toBe(route);
      for (const alias of route.aliases) {
        expect(resolveCategoryRoute(alias), alias).toBe(route);
      }
    }
  });

  it("normalizes ampersands, punctuation, and extra whitespace", () => {
    expect(normalizeCategoryName("Oils, Sauces & Spreads")).toBe(
      "oils sauces spreads",
    );
    expect(resolveCategoryRoute("Oils Sauces and Spreads")).toBe(
      resolveCategoryRoute("Oils, Sauces & Spreads"),
    );
    expect(resolveCategoryRoute("  FRESH   FRUITS  ")).toBe(
      resolveCategoryRoute("Fresh Fruits"),
    );
    expect(resolveCategoryRoute("Hair Skin and Fragrance")).toBe(
      resolveCategoryRoute("Hair, Skin & Fragrance"),
    );
  });

  it("returns null for unmapped categories instead of guessing a shelf", () => {
    expect(resolveCategoryRoute("Dairy")).toBeNull();
    expect(resolveCategoryRoute("Miscellaneous")).toBeNull();
    expect(resolveCategoryRoute("")).toBeNull();
    expect(resolveCategoryRoute(null)).toBeNull();
    expect(resolveCategoryRoute(undefined)).toBeNull();
  });
});

describe("Product category routing — automatic 3D shape selection", () => {
  it("uses the category default when the product name has no refinement", () => {
    const cases: Array<[string, string, string]> = [
      ["Staples & Grains", "Basmati Rice 5kg", "products/groceries/rice-bag"],
      ["Oils, Sauces & Spreads", "Korie Cooking Oil 2L", "products/groceries/oil-bottle"],
      ["Cereals, Snacks & Canned", "Corn Flakes 500g", "products/groceries/cereal-box"],
      ["Soft Drinks & Juices", "Coca-Cola", "products/beverages/soda-can"],
      ["Water & Multipacks", "Kilimanjaro Water 1.5L", "products/beverages/water-bottle"],
      ["Chilled Beverages", "House Drink", "products/beverages/glass-bottle"],
      ["Fresh Fruits", "Red Apples 1kg", "products/produce/fruit-basket"],
      ["Fresh Vegetables", "Vine Tomatoes 1kg", "products/produce/vegetable-crate"],
      ["Milk & Yogurt", "Fresh Whole Milk 1L", "products/dairy/milk-carton"],
      ["Butter, Cheese & Eggs", "Blue Band Butter 500g", "products/dairy/butter-tub"],
      ["Frozen Meals & Vegetables", "Frozen Chicken Nuggets", "products/dairy/frozen-pack"],
      ["Ice Cream & Poultry", "Chocolate Ice Cream 1L", "products/frozen/ice-cream-tub"],
      ["Bakery", "Fresh White Bread Loaf", "products/bakery/bread-loaf"],
      ["Meat & Seafood", "Beef Steak 1kg", "products/meat/meat-tray"],
      ["Soap & Oral Care", "Lux Beauty Soap", "products/cosmetics/soap-box"],
      ["Hair, Skin & Fragrance", "Sunsilk Shampoo", "products/cosmetics/shampoo-bottle"],
      ["Household & Cleaning", "Omo Laundry Detergent", "products/household/detergent-jug"],
      ["Electronics & Accessories", "USB Charger Cable", "products/electronics/electronics-box"],
    ];

    for (const [category, name, expected] of cases) {
      const result = resolveCategoryRouteAsset(category, name);
      expect(result.assetKey, `${category} / ${name}`).toBe(expected);
      expect(result.source, `${category} / ${name}`).toBe("category-default");
      expect(result.route?.category).toBe(category);
    }
  });

  it("refines the shape from product-name keywords inside the category", () => {
    const cases: Array<[string, string, string]> = [
      ["Staples & Grains", "Azam Wheat Flour 2kg", "products/groceries/flour-bag"],
      ["Staples & Grains", "Corn Flakes 500g", "products/groceries/cereal-box"],
      ["Staples & Grains", "Oreo Biscuits", "products/groceries/biscuits-pack"],
      ["Staples & Grains", "Zanzibar Pilau Masala Pouch", "products/groceries/snack-pouch"],
      ["Oils, Sauces & Spreads", "Strawberry Jam 450g", "products/groceries/glass-jar"],
      ["Oils, Sauces & Spreads", "Tomato Paste Can", "products/groceries/canned-food"],
      ["Cereals, Snacks & Canned", "Baked Beans Can 400g", "products/groceries/canned-food"],
      ["Cereals, Snacks & Canned", "Oreo Biscuits", "products/groceries/biscuits-pack"],
      ["Cereals, Snacks & Canned", "Zanzibar Pilau Masala Pouch", "products/groceries/snack-pouch"],
      ["Soft Drinks & Juices", "Red Bull Energy Drink 250ml", "products/beverages/energy-can"],
      ["Soft Drinks & Juices", "Ceres Mango Juice 1L", "products/beverages/juice-carton"],
      ["Soft Drinks & Juices", "Coca-Cola 1L PET Bottle", "products/beverages/soda-bottle"],
      ["Soft Drinks & Juices", "Stoney Ginger Beer Glass Bottle", "products/beverages/glass-bottle"],
      ["Water & Multipacks", "Coca-Cola 330ml Can", "products/beverages/soda-can"],
      ["Water & Multipacks", "Fanta 1L Bottle", "products/beverages/soda-bottle"],
      ["Water & Multipacks", "Stoney Ginger Beer Glass Bottle", "products/beverages/glass-bottle"],
      ["Chilled Beverages", "Fresh Mango Juice", "products/beverages/juice-carton"],
      ["Chilled Beverages", "Red Bull Energy Drink 250ml", "products/beverages/energy-can"],
      ["Chilled Beverages", "Kilimanjaro Water 1.5L", "products/beverages/water-bottle"],
      ["Chilled Beverages", "Coca-Cola 330ml Can", "products/beverages/soda-can"],
      ["Chilled Beverages", "Coca-Cola 1L PET Bottle", "products/beverages/soda-bottle"],
      ["Fresh Fruits", "Fresh Zanzibar Bananas", "products/produce/banana-bunch"],
      ["Milk & Yogurt", "Vanilla Yogurt 500ml", "products/dairy/yogurt-cup"],
      ["Butter, Cheese & Eggs", "Cheddar Cheese Wedge 250g", "products/dairy/cheese-wedge"],
      ["Butter, Cheese & Eggs", "Farm Fresh Eggs Tray", "products/dairy/egg-carton"],
      ["Frozen Meals & Vegetables", "Vanilla Ice Cream 1L", "products/frozen/ice-cream-tub"],
      ["Ice Cream & Poultry", "Frozen Chicken Wings", "products/dairy/frozen-pack"],
      ["Bakery", "Chocolate Birthday Cake", "products/bakery/cake-dome"],
      ["Bakery", "Butter Croissant 4-Pack", "products/bakery/pastry-box"],
      ["Meat & Seafood", "Fresh Tilapia Fish", "products/meat/fish-tray"],
      ["Soap & Oral Care", "Colgate Toothpaste", "products/cosmetics/toothpaste-box"],
      ["Hair, Skin & Fragrance", "Chanel Perfume", "products/cosmetics/perfume-bottle"],
      ["Hair, Skin & Fragrance", "Nivea Body Lotion", "products/cosmetics/lotion-pump"],
      ["Hair, Skin & Fragrance", "Face Cream", "products/cosmetics/cream-jar"],
      ["Household & Cleaning", "Windex Trigger Spray", "products/household/spray-bottle"],
      ["Household & Cleaning", "Toilet Tissue Pack", "products/household/tissue-pack"],
      ["Electronics & Accessories", "Electric Kettle 1.7L", "products/electronics/electric-kettle"],
      ["Electronics & Accessories", "Duracell AA Batteries", "products/electronics/battery-pack"],
    ];

    for (const [category, name, expected] of cases) {
      const result = resolveCategoryRouteAsset(category, name);
      expect(result.assetKey, `${category} / ${name}`).toBe(expected);
      expect(result.source, `${category} / ${name}`).toBe("name-rule");
      expect(result.matchedRuleLabel).toBeTruthy();
    }
  });

  it("falls back to the global shape resolver for unmapped categories", () => {
    const result = resolveCategoryRouteAsset(
      "Miscellaneous",
      "Coca-Cola 330ml Can",
    );
    expect(result.route).toBeNull();
    expect(result.source).toBe("manifest-fallback");
    expect(result.assetKey).toBe("products/beverages/soda-can");
  });
});

describe("Product category routing — automatic shelf placement", () => {
  it("selects the first free column on the mapped shelf", () => {
    const route = resolveCategoryRoute("Staples & Grains")!;
    const mapped = makeShelf({
      id: "gro-1",
      shelfCode: "SH-GRO-01",
      departmentCode: "GRO",
      positionCount: 3,
      occupiedSlots: [0],
    });
    const other = makeShelf({
      id: "gro-2",
      shelfCode: "SH-GRO-02",
      departmentCode: "GRO",
      positionCount: 3,
    });

    const plan = planCategoryShelfPlacement(route, [other, mapped]);
    expect(plan.status).toBe("free-position");
    expect(plan.shelfCode).toBe("SH-GRO-01");
    expect(plan.positionId).toBe("gro-1-pos-1");
    expect(plan.slotIndex).toBe(1);
    expect(plan.isFallbackShelf).toBe(false);
  });

  it("treats a zero-quantity position as free even if a product row remains", () => {
    const route = resolveCategoryRoute("Bakery")!;
    const mapped: RoutableShelf = {
      id: "bak-1",
      shelfCode: "SH-BAK-01",
      department: { id: "dept-BAK", code: "BAK" },
      positions: [
        {
          id: "bak-1-pos-0",
          slotIndex: 0,
          product: { id: "old-product" },
          quantity: 0,
        },
      ],
    };

    const plan = planCategoryShelfPlacement(route, [mapped]);
    expect(plan.status).toBe("free-position");
    expect(plan.positionId).toBe("bak-1-pos-0");
  });

  it("adds a new column on the mapped shelf before using another shelf", () => {
    const route = resolveCategoryRoute("Milk & Yogurt")!;
    const mapped = makeShelf({
      id: "dai-1",
      shelfCode: "FR-DAI-01",
      departmentCode: "DAI",
      positionCount: 2,
      occupiedSlots: [0, 1],
    });
    const other = makeShelf({
      id: "dai-2",
      shelfCode: "FR-DAI-02",
      departmentCode: "DAI",
      positionCount: 3,
    });

    const plan = planCategoryShelfPlacement(route, [mapped, other]);
    expect(plan.status).toBe("new-column");
    expect(plan.shelfCode).toBe("FR-DAI-01");
    expect(plan.positionId).toBe("__NEW_COLUMN__");
    expect(plan.slotIndex).toBe(2);
    expect(plan.isFallbackShelf).toBe(false);
  });

  it("falls back to another shelf in the same department when the mapped shelf is full", () => {
    const route = resolveCategoryRoute("Electronics & Accessories")!;
    const mapped = makeShelf({
      id: "elc-1",
      shelfCode: "SH-ELC-01",
      departmentCode: "ELC",
      positionCount: 12,
      occupiedSlots: Array.from({ length: 12 }, (_, index) => index),
    });
    const other = makeShelf({
      id: "elc-2",
      shelfCode: "SH-ELC-99",
      departmentCode: "ELC",
      positionCount: 3,
      occupiedSlots: [0],
    });

    const plan = planCategoryShelfPlacement(route, [mapped, other]);
    expect(plan.status).toBe("free-position");
    expect(plan.shelfCode).toBe("SH-ELC-99");
    expect(plan.positionId).toBe("elc-2-pos-1");
    expect(plan.isFallbackShelf).toBe(true);
  });

  it("adds a new column on a fallback shelf when no free positions remain", () => {
    const route = resolveCategoryRoute("Meat & Seafood")!;
    const mapped = makeShelf({
      id: "mea-1",
      shelfCode: "FR-MEA-01",
      departmentCode: "MEA",
      positionCount: 12,
      occupiedSlots: Array.from({ length: 12 }, (_, index) => index),
    });
    const other = makeShelf({
      id: "mea-2",
      shelfCode: "FR-MEA-99",
      departmentCode: "MEA",
      positionCount: 2,
      occupiedSlots: [0, 1],
    });

    const plan = planCategoryShelfPlacement(route, [mapped, other]);
    expect(plan.status).toBe("new-column");
    expect(plan.shelfCode).toBe("FR-MEA-99");
    expect(plan.positionId).toBe("__NEW_COLUMN__");
    expect(plan.isFallbackShelf).toBe(true);
  });

  it("reports full when every shelf in the department is full", () => {
    const route = resolveCategoryRoute("Household & Cleaning")!;
    const mapped = makeShelf({
      id: "hsh-1",
      shelfCode: "SH-HSH-01",
      departmentCode: "HSH",
      positionCount: 12,
      occupiedSlots: Array.from({ length: 12 }, (_, index) => index),
    });
    const other = makeShelf({
      id: "hsh-2",
      shelfCode: "SH-HSH-99",
      departmentCode: "HSH",
      positionCount: 12,
      occupiedSlots: Array.from({ length: 12 }, (_, index) => index),
    });

    const plan = planCategoryShelfPlacement(route, [mapped, other]);
    expect(plan.status).toBe("full");
    expect(plan.positionId).toBeNull();
    expect(plan.shelfCode).toBe("SH-HSH-01");
  });

  it("reports a missing department when no shelf matches the route", () => {
    const route = resolveCategoryRoute("Staples & Grains")!;
    const beverage = makeShelf({
      id: "bev-1",
      shelfCode: "SH-BEV-01",
      departmentCode: "BEV",
      positionCount: 3,
    });

    const plan = planCategoryShelfPlacement(route, [beverage]);
    expect(plan.status).toBe("department-missing");
    expect(plan.departmentCode).toBe("GRO");
    expect(plan.positionId).toBeNull();
  });

  it("uses another shelf in the department when the mapped shelf is missing", () => {
    const route = resolveCategoryRoute("Staples & Grains")!;
    const other = makeShelf({
      id: "gro-2",
      shelfCode: "SH-GRO-02",
      departmentCode: "GRO",
      positionCount: 3,
      occupiedSlots: [0],
    });

    const plan = planCategoryShelfPlacement(route, [other]);
    expect(plan.status).toBe("free-position");
    expect(plan.shelfCode).toBe("SH-GRO-02");
    expect(plan.positionId).toBe("gro-2-pos-1");
    expect(plan.isFallbackShelf).toBe(true);
  });
});

describe("Product category routing — seeding shelf-aligned categories", () => {
  it("plans all 18 routes when no categories exist", () => {
    const plan = planCategoryRouteSeeding([]);
    expect(plan.covered).toHaveLength(0);
    expect(plan.missing).toHaveLength(18);
    expect(plan.missing.map((route) => route.category)).toEqual([
      ...SUGGESTED_CATEGORY_NAMES,
    ]);
  });

  it("treats canonical names, aliases, and case variants as existing", () => {
    const plan = planCategoryRouteSeeding([
      "Bakery",
      "Soft Drinks",
      "oils, sauces & spreads",
      "FRESH FRUITS",
    ]);
    expect(plan.covered.map((route) => route.category).sort()).toEqual(
      [
        "Bakery",
        "Fresh Fruits",
        "Oils, Sauces & Spreads",
        "Soft Drinks & Juices",
      ].sort(),
    );
    expect(plan.missing).toHaveLength(14);
  });

  it("does not let generic unmapped names cover a route", () => {
    const plan = planCategoryRouteSeeding([
      "Dairy",
      "Groceries",
      "Miscellaneous",
    ]);
    expect(plan.covered).toHaveLength(0);
    expect(plan.missing).toHaveLength(18);
  });

  it("counts duplicate aliases for the same route only once", () => {
    const plan = planCategoryRouteSeeding(["Bakery", "Bread", "Pastries"]);
    expect(plan.covered.map((route) => route.category)).toEqual(["Bakery"]);
    expect(plan.missing).toHaveLength(17);
  });

  it("builds a description with department label, code, and shelf code", () => {
    const route = resolveCategoryRoute("Staples & Grains")!;
    const description = categoryRouteDescription(route);
    expect(description).toContain("Groceries");
    expect(description).toContain("GRO");
    expect(description).toContain("SH-GRO-01");
  });
});
