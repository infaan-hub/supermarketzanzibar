// Static category-driven shelf routing for product registration (Option A).
//
// Each shelf-aligned category maps to exactly one physical department + shelf,
// a default 3D product shape, and optional product-name refinements. No database
// schema changes are required: managers only need to create categories whose
// names (or aliases) match this catalogue.
//
// The resolver deliberately refuses to guess when a category is not mapped. The
// product form shows an "unmapped category" warning and leaves the advanced
// placement controls available instead of silently assigning the wrong shelf.

import {
  getAssetEntry,
  resolveProductAsset,
  type AssetManifestEntry,
  type ProductDepartmentCode,
} from "@/lib/digital-twin/asset-manifest";

/** A product-name refinement inside a single category route. */
export interface CategoryNameRule {
  /** Case-insensitive pattern tested against the product name. */
  readonly pattern: RegExp;
  /** Valid `products/...` asset key to use when the pattern matches. */
  readonly assetKey: string;
  /** Human-readable rule label, used by tests and the form summary. */
  readonly label: string;
}

/** One shelf-aligned category route. */
export interface ProductCategoryRoute {
  /** Canonical category name the manager should create/select. */
  readonly category: string;
  /** Alternative names accepted by `resolveCategoryRoute`. */
  readonly aliases: readonly string[];
  /** Department code from the physical digital-twin layout. */
  readonly departmentCode: ProductDepartmentCode;
  /** Physical shelf fixture code from `SHELF_FIXTURES`. */
  readonly shelfCode: string;
  /** Default 3D product shape for this category. */
  readonly defaultAssetKey: string;
  /** Optional product-name refinements, evaluated in order. */
  readonly nameRules: readonly CategoryNameRule[];
}

/**
 * The 18 shelf-aligned categories, one per physical shelf.
 *
 * Keep this list in sync with `SHELF_FIXTURES` in
 * `lib/digital-twin/spatial-plan.ts` and the product asset keys in
 * `lib/digital-twin/asset-manifest.ts`.
 */
export const PRODUCT_CATEGORY_ROUTES: readonly ProductCategoryRoute[] = [
  {
    category: "Staples & Grains",
    aliases: [
      "Staples",
      "Grains",
      "Rice & Grains",
      "Grains & Staples",
      "Grocery Staples",
      "Pantry Staples",
    ],
    departmentCode: "GRO",
    shelfCode: "SH-GRO-01",
    defaultAssetKey: "products/groceries/rice-bag",
    nameRules: [
      {
        pattern:
          /\b(flour|unga|wheat|maize|sembe|sugar|sukari|salt|baking)\b/,
        assetKey: "products/groceries/flour-bag",
        label: "flour / sugar / baking",
      },
      {
        pattern:
          /\b(cereal|oats|corn\s?flakes|weetabix|granola|pasta|spaghetti|macaroni|noodle|noodles)\b/,
        assetKey: "products/groceries/cereal-box",
        label: "cereal / pasta box",
      },
      {
        pattern:
          /\b(biscuit|biscuits|cookie|cookies|wafer|cracker|oreo|marie|digestive)\b/,
        assetKey: "products/groceries/biscuits-pack",
        label: "biscuits / cookies",
      },
      {
        pattern:
          /\b(chips|crisps|coffee|tea|spice|pilau|masala|clove|cinnamon|nuts|cashew|almond|popcorn|pouch|sachet|snack)\b/,
        assetKey: "products/groceries/snack-pouch",
        label: "snack / coffee / spice pouch",
      },
    ],
  },
  {
    category: "Oils, Sauces & Spreads",
    aliases: [
      "Oils",
      "Sauces",
      "Spreads",
      "Oils & Sauces",
      "Cooking Oils",
      "Sauces & Spreads",
      "Oils Sauces & Spreads",
    ],
    departmentCode: "GRO",
    shelfCode: "SH-GRO-02",
    defaultAssetKey: "products/groceries/oil-bottle",
    nameRules: [
      {
        pattern:
          /\b(jam|honey|peanut\s?butter|mayonnaise|mayo|ketchup|sauce|chutney|pickle|nutella|jar|marmalade|mustard|spread)\b/,
        assetKey: "products/groceries/glass-jar",
        label: "jam / sauce / spread jar",
      },
      {
        pattern: /\b(can|tin|canned|tomato\s?paste|puree)\b/,
        assetKey: "products/groceries/canned-food",
        label: "canned sauce / paste",
      },
    ],
  },
  {
    category: "Cereals, Snacks & Canned",
    aliases: [
      "Cereals",
      "Snacks",
      "Canned",
      "Cereals & Canned",
      "Breakfast Cereals",
      "Snacks & Canned",
      "Cereals Snacks & Canned",
    ],
    departmentCode: "GRO",
    shelfCode: "SH-GRO-03",
    defaultAssetKey: "products/groceries/cereal-box",
    nameRules: [
      {
        pattern:
          /\b(biscuit|biscuits|cookie|cookies|wafer|cracker|oreo|marie|digestive)\b/,
        assetKey: "products/groceries/biscuits-pack",
        label: "biscuits / cookies",
      },
      {
        pattern:
          /\b(can|tin|canned|baked\s?beans|tomato\s?paste|sardine|sardines|tuna|corned\s?beef)\b/,
        assetKey: "products/groceries/canned-food",
        label: "canned food",
      },
      {
        pattern:
          /\b(chips|crisps|coffee|tea|majani|spice|pilau|masala|clove|cinnamon|nuts|cashew|almond|popcorn|pouch|sachet|snack)\b/,
        assetKey: "products/groceries/snack-pouch",
        label: "snack / coffee / spice pouch",
      },
    ],
  },
  {
    category: "Soft Drinks & Juices",
    aliases: [
      "Soft Drinks",
      "Juices",
      "Sodas",
      "Drinks",
      "Soda & Juice",
      "Soft Drinks & Juice",
    ],
    departmentCode: "BEV",
    shelfCode: "SH-BEV-01",
    defaultAssetKey: "products/beverages/soda-can",
    nameRules: [
      {
        pattern:
          /\b(energy\s?drink|red\s?bull|monster|azania\s?energy|mo\s?energy|power\s?play|predator|energy)\b/,
        assetKey: "products/beverages/energy-can",
        label: "energy drink can",
      },
      {
        pattern:
          /\b(juice|nectar|smoothie|ceres|del\s?monte|squash)\b/,
        assetKey: "products/beverages/juice-carton",
        label: "juice carton",
      },
      {
        pattern:
          /\b(water|aqua|kilimanjaro|uhai|dasani|afya|sparkling\s?water|mineral)\b/,
        assetKey: "products/beverages/water-bottle",
        label: "water bottle",
      },
      {
        pattern:
          /\b(glass\s?bottle|wine|cider|ginger\s?beer|stoney|malt|sparkling\s?grape)\b/,
        assetKey: "products/beverages/glass-bottle",
        label: "glass beverage bottle",
      },
      {
        pattern: /\b(bottle|pet|1\s?l|1\.5\s?l|2\s?l|liter|litre)\b/,
        assetKey: "products/beverages/soda-bottle",
        label: "PET / bottled soft drink",
      },
    ],
  },
  {
    category: "Water & Multipacks",
    aliases: [
      "Water",
      "Multipacks",
      "Mineral Water",
      "Drinking Water",
      "Water & Multi-packs",
    ],
    departmentCode: "BEV",
    shelfCode: "SH-BEV-02",
    defaultAssetKey: "products/beverages/water-bottle",
    nameRules: [
      {
        pattern:
          /\b(energy\s?drink|red\s?bull|monster|azania\s?energy|mo\s?energy|power\s?play|predator|energy)\b/,
        assetKey: "products/beverages/energy-can",
        label: "energy drink can",
      },
      {
        pattern:
          /\b(juice|nectar|smoothie|ceres|del\s?monte|squash)\b/,
        assetKey: "products/beverages/juice-carton",
        label: "juice carton",
      },
      {
        pattern: /\b(can|330\s?ml|355\s?ml)\b/,
        assetKey: "products/beverages/soda-can",
        label: "soda can",
      },
      {
        pattern:
          /\b(cola|coke|soda|fanta|sprite|pepsi|mirinda|novida|tonic|drink)\b/,
        assetKey: "products/beverages/soda-bottle",
        label: "soda bottle",
      },
      {
        pattern:
          /\b(glass\s?bottle|wine|cider|ginger\s?beer|stoney|malt|sparkling\s?grape)\b/,
        assetKey: "products/beverages/glass-bottle",
        label: "glass beverage bottle",
      },
    ],
  },
  {
    category: "Chilled Beverages",
    aliases: [
      "Chilled Drinks",
      "Cold Beverages",
      "Chilled Beverage",
      "Beverage Chiller",
      "Chilled Juices",
    ],
    departmentCode: "BEV",
    shelfCode: "FR-BEV-01",
    defaultAssetKey: "products/beverages/glass-bottle",
    nameRules: [
      {
        pattern:
          /\b(energy\s?drink|red\s?bull|monster|azania\s?energy|mo\s?energy|power\s?play|predator|energy)\b/,
        assetKey: "products/beverages/energy-can",
        label: "energy drink can",
      },
      {
        pattern:
          /\b(juice|nectar|smoothie|ceres|del\s?monte|squash)\b/,
        assetKey: "products/beverages/juice-carton",
        label: "juice carton",
      },
      {
        pattern:
          /\b(water|aqua|kilimanjaro|uhai|dasani|afya|mineral)\b/,
        assetKey: "products/beverages/water-bottle",
        label: "water bottle",
      },
      {
        pattern: /\b(can|330\s?ml|355\s?ml)\b/,
        assetKey: "products/beverages/soda-can",
        label: "soda can",
      },
      {
        pattern: /\b(bottle|pet|1\s?l|1\.5\s?l|2\s?l|liter|litre)\b/,
        assetKey: "products/beverages/soda-bottle",
        label: "PET / bottled soft drink",
      },
    ],
  },
  {
    category: "Fresh Fruits",
    aliases: ["Fruits", "Fresh Fruit", "Fruit", "Produce Fruits"],
    departmentCode: "PRO",
    shelfCode: "SH-PRO-01",
    defaultAssetKey: "products/produce/fruit-basket",
    nameRules: [
      {
        pattern: /\b(banana|bananas|ndizi|plantain|plantains)\b/,
        assetKey: "products/produce/banana-bunch",
        label: "banana bunch",
      },
    ],
  },
  {
    category: "Fresh Vegetables",
    aliases: [
      "Vegetables",
      "Fresh Veg",
      "Veggies",
      "Produce Vegetables",
      "Vegetable",
    ],
    departmentCode: "PRO",
    shelfCode: "SH-PRO-02",
    defaultAssetKey: "products/produce/vegetable-crate",
    nameRules: [],
  },
  {
    category: "Milk & Yogurt",
    aliases: ["Milk", "Yogurt", "Yoghurt", "Milk & Yoghurt"],
    departmentCode: "DAI",
    shelfCode: "FR-DAI-01",
    defaultAssetKey: "products/dairy/milk-carton",
    nameRules: [
      {
        pattern: /\b(yogurt|yoghurt|mtindi|lassi|mousse)\b/,
        assetKey: "products/dairy/yogurt-cup",
        label: "yogurt cup / tub",
      },
    ],
  },
  {
    category: "Butter, Cheese & Eggs",
    aliases: [
      "Butter",
      "Cheese",
      "Eggs",
      "Butter Cheese & Eggs",
      "Dairy Butter Cheese & Eggs",
    ],
    departmentCode: "DAI",
    shelfCode: "FR-DAI-02",
    defaultAssetKey: "products/dairy/butter-tub",
    nameRules: [
      {
        pattern: /\b(cheese|cheddar|mozzarella|parmesan|gouda|feta|brie)\b/,
        assetKey: "products/dairy/cheese-wedge",
        label: "cheese wedge",
      },
      {
        pattern: /\b(egg|eggs|mayai)\b/,
        assetKey: "products/dairy/egg-carton",
        label: "egg carton",
      },
    ],
  },
  {
    category: "Frozen Meals & Vegetables",
    aliases: [
      "Frozen Meals",
      "Frozen Vegetables",
      "Frozen Food",
      "Frozen Foods",
      "Frozen",
      "Frozen Meal & Vegetables",
    ],
    departmentCode: "FRZ",
    shelfCode: "FR-FRZ-01",
    defaultAssetKey: "products/dairy/frozen-pack",
    nameRules: [
      {
        pattern: /\b(ice\s?cream|gelato|sorbet|frozen\s?yogurt)\b/,
        assetKey: "products/frozen/ice-cream-tub",
        label: "ice cream tub",
      },
    ],
  },
  {
    category: "Ice Cream & Poultry",
    aliases: [
      "Ice Cream",
      "Poultry",
      "Frozen Poultry",
      "Ice Cream & Frozen Poultry",
    ],
    departmentCode: "FRZ",
    shelfCode: "FR-FRZ-02",
    defaultAssetKey: "products/frozen/ice-cream-tub",
    nameRules: [
      {
        pattern:
          /\b(chicken|poultry|turkey|duck|wing|wings|drumstick|nugget|nuggets)\b/,
        assetKey: "products/dairy/frozen-pack",
        label: "frozen poultry / meal tray",
      },
    ],
  },
  {
    category: "Bakery",
    aliases: [
      "Bread",
      "Pastries",
      "Bakery & Bread",
      "Bread & Pastries",
      "Cakes & Pastries",
    ],
    departmentCode: "BAK",
    shelfCode: "SH-BAK-01",
    defaultAssetKey: "products/bakery/bread-loaf",
    nameRules: [
      {
        pattern: /\b(cake|gateau|torte|cheesecake|birthday)\b/,
        assetKey: "products/bakery/cake-dome",
        label: "cake dome",
      },
      {
        pattern:
          /\b(croissant|pastry|danish|muffin|donut|doughnut|bun|scone|cupcake|tart|pie)\b/,
        assetKey: "products/bakery/pastry-box",
        label: "pastry clamshell",
      },
    ],
  },
  {
    category: "Meat & Seafood",
    aliases: [
      "Meat",
      "Seafood",
      "Meat & Fish",
      "Fish & Seafood",
      "Butcher",
      "Butchery",
    ],
    departmentCode: "MEA",
    shelfCode: "FR-MEA-01",
    defaultAssetKey: "products/meat/meat-tray",
    nameRules: [
      {
        pattern:
          /\b(fish|salmon|tilapia|tuna|prawn|prawns|shrimp|octopus|calamari|squid|crab|seafood|samaki)\b/,
        assetKey: "products/meat/fish-tray",
        label: "fish / seafood tray",
      },
    ],
  },
  {
    category: "Soap & Oral Care",
    aliases: [
      "Soap",
      "Oral Care",
      "Personal Care",
      "Soap & Toothpaste",
      "Hygiene",
    ],
    departmentCode: "COS",
    shelfCode: "SH-COS-01",
    defaultAssetKey: "products/cosmetics/soap-box",
    nameRules: [
      {
        pattern:
          /\b(toothpaste|tooth\s?brush|mouthwash|colgate|sensodyne|dental|oral|pepsodent)\b/,
        assetKey: "products/cosmetics/toothpaste-box",
        label: "toothpaste carton",
      },
    ],
  },
  {
    category: "Hair, Skin & Fragrance",
    aliases: [
      "Hair Care",
      "Skin Care",
      "Fragrance",
      "Cosmetics",
      "Beauty",
      "Grooming",
      "Hair Skin & Fragrance",
    ],
    departmentCode: "COS",
    shelfCode: "SH-COS-02",
    defaultAssetKey: "products/cosmetics/shampoo-bottle",
    nameRules: [
      {
        pattern:
          /\b(perfume|cologne|fragrance|eau\s?de|parfum|body\s?mist)\b/,
        assetKey: "products/cosmetics/perfume-bottle",
        label: "perfume flacon",
      },
      {
        pattern:
          /\b(lotion|moisturizer|hand\s?wash|body\s?wash|pump|sunscreen)\b/,
        assetKey: "products/cosmetics/lotion-pump",
        label: "lotion pump",
      },
      {
        pattern:
          /\b(face\s?cream|body\s?cream|night\s?cream|day\s?cream|pomade|petroleum\s?jelly|balm|nivea|vaseline)\b/,
        assetKey: "products/cosmetics/cream-jar",
        label: "cream jar",
      },
    ],
  },
  {
    category: "Household & Cleaning",
    aliases: [
      "Household",
      "Cleaning",
      "Cleaning Supplies",
      "Household Cleaning",
      "Paper Goods",
      "Household & Paper",
    ],
    departmentCode: "HSH",
    shelfCode: "SH-HSH-01",
    defaultAssetKey: "products/household/detergent-jug",
    nameRules: [
      {
        pattern:
          /\b(spray|windex|glass\s?clean|surface\s?clean|disinfectant\s?spray|air\s?freshener|trigger)\b/,
        assetKey: "products/household/spray-bottle",
        label: "spray bottle",
      },
      {
        pattern:
          /\b(tissue|toilet\s?paper|kitchen\s?roll|paper\s?towel|serviette|napkin)\b/,
        assetKey: "products/household/tissue-pack",
        label: "tissue / paper pack",
      },
    ],
  },
  {
    category: "Electronics & Accessories",
    aliases: [
      "Electronics",
      "Accessories",
      "Tech Accessories",
      "Electronics Accessories",
      "Appliances",
      "Tech",
    ],
    departmentCode: "ELC",
    shelfCode: "SH-ELC-01",
    defaultAssetKey: "products/electronics/electronics-box",
    nameRules: [
      {
        pattern:
          /\b(kettle|blender|toaster|iron|appliance|cooker|mixer)\b/,
        assetKey: "products/electronics/electric-kettle",
        label: "electric kettle / appliance",
      },
      {
        pattern:
          /\b(battery|batteries|duracell|energizer|alkaline|\baa\b|\baaa\b)\b/,
        assetKey: "products/electronics/battery-pack",
        label: "battery blister pack",
      },
    ],
  },
];

/** Canonical category names the product form can offer as suggestions. */
export const SUGGESTED_CATEGORY_NAMES: readonly string[] =
  PRODUCT_CATEGORY_ROUTES.map((route) => route.category);

/**
 * Normalize a category name for tolerant matching:
 * - lowercase
 * - `&` / `+` become "and", then the word "and" is dropped
 * - punctuation collapses to spaces
 *
 * This makes "Oils, Sauces & Spreads", "Oils Sauces and Spreads", and
 * "oils sauces spreads" all resolve to the same route.
 */
export function normalizeCategoryName(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\+/g, " and ")
    .replace(/\band\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ROUTE_BY_NORMALIZED_NAME = (() => {
  const map = new Map<string, ProductCategoryRoute>();
  for (const route of PRODUCT_CATEGORY_ROUTES) {
    for (const name of [route.category, ...route.aliases]) {
      const key = normalizeCategoryName(name);
      if (!key) continue;
      // First route wins. The catalogue has no intentional duplicate aliases.
      if (!map.has(key)) map.set(key, route);
    }
  }
  return map;
})();

/**
 * Resolve a category name (or alias) to its static shelf route.
 * Returns `null` for unmapped categories so the caller can warn instead of
 * silently placing the product on an arbitrary shelf.
 */
export function resolveCategoryRoute(
  categoryName: string | null | undefined,
): ProductCategoryRoute | null {
  const key = normalizeCategoryName(categoryName);
  if (!key) return null;
  return ROUTE_BY_NORMALIZED_NAME.get(key) ?? null;
}

export interface CategoryRouteSeedingPlan {
  /** Routes that have no matching category yet, in catalogue order. */
  missing: ProductCategoryRoute[];
  /** Routes already covered by a canonical name or an alias. */
  covered: ProductCategoryRoute[];
}

/**
 * Compare the existing category names against the 18 shelf-aligned routes.
 *
 * A route counts as covered when any existing category resolves to it, so a
 * pre-existing alias such as "Bakery & Bread" prevents a duplicate "Bakery"
 * row. Unmapped generic names (for example "Dairy") never cover a route.
 */
export function planCategoryRouteSeeding(
  existingCategoryNames: readonly string[],
): CategoryRouteSeedingPlan {
  const coveredNames = new Set<string>();
  for (const name of existingCategoryNames) {
    const route = resolveCategoryRoute(name);
    if (route) coveredNames.add(route.category);
  }

  const missing: ProductCategoryRoute[] = [];
  const covered: ProductCategoryRoute[] = [];
  for (const route of PRODUCT_CATEGORY_ROUTES) {
    if (coveredNames.has(route.category)) {
      covered.push(route);
    } else {
      missing.push(route);
    }
  }

  return { missing, covered };
}

/** Description stored on auto-created shelf-aligned categories. */
export function categoryRouteDescription(
  route: ProductCategoryRoute,
): string {
  const departmentLabel =
    getAssetEntry(route.defaultAssetKey)?.departmentLabel ??
    route.departmentCode;
  return `Shelf-aligned category for ${departmentLabel} (${route.departmentCode}) · auto-routed to ${route.shelfCode}.`;
}

export interface CategoryRouteAssetResolution {
  /** The matched route, or `null` when the category is unmapped. */
  route: ProductCategoryRoute | null;
  /** Resolved valid `products/...` asset key. */
  assetKey: string;
  /** Full manifest entry for the resolved shape. */
  entry: AssetManifestEntry;
  /** Why this shape was chosen. */
  source: "name-rule" | "category-default" | "manifest-fallback";
  /** Label of the matching name rule, when `source === "name-rule"`. */
  matchedRuleLabel: string | null;
}

/**
 * Resolve the 3D product shape for a category + product name.
 *
 * Mapped categories use their scoped name rules first, then the category
 * default. Unmapped categories fall back to the existing global resolver so
 * the form still previews a sensible shape.
 */
export function resolveCategoryRouteAsset(
  categoryName: string | null | undefined,
  productName: string,
): CategoryRouteAssetResolution {
  const route = resolveCategoryRoute(categoryName);
  const trimmedName = productName.trim();

  if (route) {
    if (trimmedName) {
      const nameLower = trimmedName.toLowerCase();
      for (const rule of route.nameRules) {
        if (rule.pattern.test(nameLower)) {
          const entry = getAssetEntry(rule.assetKey);
          if (entry) {
            return {
              route,
              assetKey: entry.key,
              entry,
              source: "name-rule",
              matchedRuleLabel: rule.label,
            };
          }
        }
      }
    }

    const entry =
      getAssetEntry(route.defaultAssetKey) ??
      resolveProductAsset(trimmedName || "Product", categoryName);

    return {
      route,
      assetKey: entry.key,
      entry,
      source: "category-default",
      matchedRuleLabel: null,
    };
  }

  const entry = resolveProductAsset(trimmedName || "Product", categoryName);
  return {
    route: null,
    assetKey: entry.key,
    entry,
    source: "manifest-fallback",
    matchedRuleLabel: null,
  };
}

/** Minimal shelf shape needed by `planCategoryShelfPlacement`. */
export interface RoutableShelfPosition {
  id: string;
  slotIndex: number;
  product: unknown;
  quantity: number;
}

/** Minimal shelf shape needed by `planCategoryShelfPlacement`. */
export interface RoutableShelf {
  id: string;
  shelfCode: string;
  department: { id: string; code: string };
  positions: readonly RoutableShelfPosition[];
}

export interface CategoryShelfPlan {
  status: "free-position" | "new-column" | "full" | "department-missing";
  departmentCode: ProductDepartmentCode;
  departmentId: string | null;
  shelfCode: string | null;
  shelfId: string | null;
  /** A real shelf-position id, `__NEW_COLUMN__`, or `null` when full/missing. */
  positionId: string | null;
  /** Zero-based slot index for a free position, or the next column index. */
  slotIndex: number | null;
  /** True when another shelf in the same department was used instead of the mapped shelf. */
  isFallbackShelf: boolean;
}

function firstFreePosition(
  shelf: RoutableShelf,
): RoutableShelfPosition | null {
  const sorted = [...shelf.positions].sort(
    (a, b) => a.slotIndex - b.slotIndex,
  );
  return (
    sorted.find((position) => !(position.product && position.quantity > 0)) ??
    null
  );
}

/**
 * Choose where a routed product should go:
 *
 * 1. First free column on the mapped shelf (lowest slot index).
 * 2. A new column on the mapped shelf when it still has room.
 * 3. A free column on another shelf in the same department.
 * 4. A new column on another shelf in the same department.
 * 5. Report `full` so the form can save without placement instead of guessing.
 */
export function planCategoryShelfPlacement(
  route: ProductCategoryRoute,
  shelves: readonly RoutableShelf[],
  maxColumnsPerShelf = 12,
): CategoryShelfPlan {
  const departmentShelves = shelves.filter(
    (shelf) => shelf.department.code === route.departmentCode,
  );

  if (departmentShelves.length === 0) {
    return {
      status: "department-missing",
      departmentCode: route.departmentCode,
      departmentId: null,
      shelfCode: null,
      shelfId: null,
      positionId: null,
      slotIndex: null,
      isFallbackShelf: false,
    };
  }

  const mappedShelf =
    departmentShelves.find((shelf) => shelf.shelfCode === route.shelfCode) ??
    null;
  const otherShelves = mappedShelf
    ? departmentShelves.filter((shelf) => shelf.id !== mappedShelf.id)
    : departmentShelves;

  if (mappedShelf) {
    const free = firstFreePosition(mappedShelf);
    if (free) {
      return {
        status: "free-position",
        departmentCode: route.departmentCode,
        departmentId: mappedShelf.department.id,
        shelfCode: mappedShelf.shelfCode,
        shelfId: mappedShelf.id,
        positionId: free.id,
        slotIndex: free.slotIndex,
        isFallbackShelf: false,
      };
    }

    if (mappedShelf.positions.length < maxColumnsPerShelf) {
      return {
        status: "new-column",
        departmentCode: route.departmentCode,
        departmentId: mappedShelf.department.id,
        shelfCode: mappedShelf.shelfCode,
        shelfId: mappedShelf.id,
        positionId: "__NEW_COLUMN__",
        slotIndex: mappedShelf.positions.length,
        isFallbackShelf: false,
      };
    }
  }

  for (const shelf of otherShelves) {
    const free = firstFreePosition(shelf);
    if (free) {
      return {
        status: "free-position",
        departmentCode: route.departmentCode,
        departmentId: shelf.department.id,
        shelfCode: shelf.shelfCode,
        shelfId: shelf.id,
        positionId: free.id,
        slotIndex: free.slotIndex,
        isFallbackShelf: true,
      };
    }
  }

  for (const shelf of otherShelves) {
    if (shelf.positions.length < maxColumnsPerShelf) {
      return {
        status: "new-column",
        departmentCode: route.departmentCode,
        departmentId: shelf.department.id,
        shelfCode: shelf.shelfCode,
        shelfId: shelf.id,
        positionId: "__NEW_COLUMN__",
        slotIndex: shelf.positions.length,
        isFallbackShelf: true,
      };
    }
  }

  const fallbackShelf = mappedShelf ?? departmentShelves[0];
  return {
    status: "full",
    departmentCode: route.departmentCode,
    departmentId: fallbackShelf.department.id,
    shelfCode: fallbackShelf.shelfCode,
    shelfId: fallbackShelf.id,
    positionId: null,
    slotIndex: null,
    isFallbackShelf: false,
  };
}
