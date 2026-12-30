import { z } from 'zod';

export const CATEGORY_IDS = [
  'sport-shirt',
  't-shirt',
  'shorts',
  'trousers',
  'bottoms',
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

export const CATEGORY_META: Record<
  CategoryId,
  { label: string; shortLabel: string; description: string }
> = {
  'sport-shirt': {
    label: 'Sport Shirts',
    shortLabel: 'Sport Shirts',
    description: 'Breathable match jerseys and performance club-grade tops.',
  },
  't-shirt': {
    label: 'T-Shirts',
    shortLabel: 'T-Shirts',
    description: 'Lightweight dry-fit tees built for gym, pitch, and run sessions.',
  },
  shorts: {
    label: 'Shorts',
    shortLabel: 'Shorts',
    description: 'Quick-dry match and 2-in-1 training shorts with secure pockets.',
  },
  trousers: {
    label: 'Trousers',
    shortLabel: 'Trousers',
    description: 'Tapered track trousers and tech joggers with stretch mobility.',
  },
  bottoms: {
    label: 'Bottoms',
    shortLabel: 'Bottoms',
    description: 'Compression tights and base-layer athletic bottoms for peak recovery.',
  },
};

export const FIT_OPTIONS = [
  'Athletic Fit',
  'Regular Fit',
  'Relaxed Fit',
  'Compression Fit',
] as const;

export const DEFAULT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;

export const SafeSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, numbers, and hyphens only');

export const SafeImagePathSchema = z
  .string()
  .min(18)
  .max(180)
  .regex(
    /^\/images\/products\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9][a-z0-9._-]*\.webp$/,
    'Image path must be /images/products/<slug>/<file>.webp with safe characters only'
  )
  .refine((val) => !val.includes('..') && !val.includes('//'), {
    message: 'Image path cannot contain traversal sequences',
  });

export const ProductImageSchema = z.object({
  src: SafeImagePathSchema,
  alt: z.string().trim().min(2).max(140),
  width: z.number().int().min(100).max(6000),
  height: z.number().int().min(100).max(6000),
});

export const ProductSchema = z
  .object({
    id: SafeSlugSchema,
    name: z.string().trim().min(2).max(100),
    category: z.enum(CATEGORY_IDS),
    collection: z.string().trim().min(2).max(60),
    subtitle: z.string().trim().min(2).max(120),
    description: z.string().trim().min(10).max(600),
    fabric: z.string().trim().min(3).max(140),
    fit: z.enum(FIT_OPTIONS),
    price: z.number().int().positive().max(1_000_000),
    compareAtPrice: z.number().int().positive().max(1_000_000).optional(),
    sizes: z.array(z.string().trim().min(1).max(16)).min(1).max(12),
    colors: z.array(z.string().trim().min(2).max(40)).min(1).max(8),
    badge: z.string().trim().min(2).max(24).optional(),
    featured: z.boolean().default(false),
    inStock: z.boolean().default(true),
    images: z.array(ProductImageSchema).min(1).max(10),
  })
  .superRefine((product, ctx) => {
    if (
      product.compareAtPrice !== undefined &&
      product.compareAtPrice <= product.price
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['compareAtPrice'],
        message: 'compareAtPrice must be greater than price',
      });
    }
    const sizeSet = new Set(product.sizes);
    if (sizeSet.size !== product.sizes.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sizes'],
        message: 'Sizes must be unique',
      });
    }
  });

export const ProductsCatalogSchema = z
  .object({
    version: z.literal(1),
    updatedAt: z.string().min(10).max(40),
    products: z.array(ProductSchema).max(500),
  })
  .superRefine((catalog, ctx) => {
    const seen = new Set<string>();
    catalog.products.forEach((p, idx) => {
      if (seen.has(p.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['products', idx, 'id'],
          message: `Duplicate product id "${p.id}"`,
        });
      }
      seen.add(p.id);
    });
  });

export const SiteConfigSchema = z.object({
  brandName: z.string().trim().min(2).max(60),
  brandHighlight: z.string().trim().min(1).max(30),
  tagline: z.string().trim().min(2).max(120),
  description: z.string().trim().min(10).max(240),
  whatsappNumber: z
    .string()
    .regex(/^\d{8,15}$/, 'WhatsApp number must be 8-15 digits only (country code + number)'),
  whatsappDisplay: z.string().trim().min(6).max(32),
  currencySymbol: z.string().trim().min(1).max(8),
  hero: z.object({
    eyebrow: z.string().trim().min(2).max(80),
    headlinePrefix: z.string().trim().min(1).max(40),
    headlineHighlight: z.string().trim().min(1).max(40),
    headlineSuffix: z.string().trim().max(40),
    lead: z.string().trim().min(10).max(260),
    primaryCta: z.string().trim().min(2).max(40),
    secondaryCta: z.string().trim().min(2).max(40),
  }),
  perks: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(50),
        subtitle: z.string().trim().min(4).max(120),
      })
    )
    .min(1)
    .max(6),
  offer: z.object({
    enabled: z.boolean(),
    tag: z.string().trim().min(2).max(40),
    title: z.string().trim().min(2).max(80),
    items: z.array(z.string().trim().min(2).max(120)).min(1).max(8),
    boxNote: z.string().trim().min(2).max(100),
    footNote: z.string().trim().min(2).max(140),
    whatsappPackageLine: z.string().trim().max(220),
  }),
  sizeGuide: z
    .array(
      z.object({
        size: z.string().trim().min(1).max(12),
        chest: z.string().trim().min(1).max(24),
        waist: z.string().trim().min(1).max(24),
        length: z.string().trim().min(1).max(24),
      })
    )
    .min(1)
    .max(12),
});

export type ProductImage = z.infer<typeof ProductImageSchema>;
export type Product = z.infer<typeof ProductSchema>;
export type ProductsCatalog = z.infer<typeof ProductsCatalogSchema>;
export type SiteConfig = z.infer<typeof SiteConfigSchema>;
