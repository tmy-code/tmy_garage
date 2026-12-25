import { z } from 'zod';
import { cleanSpecs, PART_CATEGORIES, specsProblem } from './catalogue.ts';
import { FUEL_LIMITS, fillupProblem } from './fuel.ts';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a date like 2026-10-24');
const odometer = z.number().int().min(0).max(5_000_000);
const clientId = z.string().min(8).max(64);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const vehicleKind = z.enum(['car', 'motorcycle']);
export const specGroup = z.enum(['fluids', 'parts', 'torque', 'other']);
// What a Vehicle is built with (its Build), which decides its Standard Parts.
export const fuelType = z.enum(['petrol', 'flexfuel', 'diesel', 'hybrid', 'phev', 'electric']);
export const transmission = z.enum(['manual', 'automatic', 'dct', 'cvt', 'e_cvt', 'single_speed']);
export const drivetrain = z.enum(['fwd', 'rwd', 'awd']);
export const distribution = z.enum(['belt', 'chain', 'none']);
export const finalDrive = z.enum(['chain', 'belt', 'shaft', 'gear', 'none']);
export const cooling = z.enum(['liquid', 'air']);
export const documentOwnerKind = z.enum(['vehicle', 'service']);
export const documentType = z.enum(['registration', 'invoice', 'manual', 'photo', 'other']);
export const partUnit = z.enum(['piece', 'litre']);
/** What is done to the part: replace it, inspect it, clean it or adjust it. */
export const taskAction = z.enum(['replace', 'inspect', 'clean', 'adjust']);
/** Who did the work of a Service. */
export const performedBy = z.enum(['diy', 'garage', 'dealership']);
/** Maintenance of the plan, or a repair outside it. */
export const serviceKind = z.enum(['maintenance', 'repair']);
const quantity = z.number().positive().max(10_000);
const unitPrice = z
  .number()
  .min(0)
  .max(100_000)
  .nullish()
  .transform((v) => v ?? null);

const flag = z
  .boolean()
  .nullish()
  .transform((v) => v ?? false);

export const vehicleInput = z
  .object({
    kind: vehicleKind,
    name: z.string().trim().min(1).max(80),
    make: z.string().trim().min(1).max(60),
    model: z.string().trim().min(1).max(60),
    vin: optionalText(17),
    firstRegistrationDate: isoDate.nullish().transform((v) => v ?? null),
    purchaseDate: isoDate.nullish().transform((v) => v ?? null),
    // The Build: which details are required, and which go together, depends on the kind and fuel (see catalogue.ts).
    fuel: fuelType.nullish().transform((v) => v ?? null),
    transmission: transmission.nullish().transform((v) => v ?? null),
    drivetrain: drivetrain.nullish().transform((v) => v ?? null),
    distribution: distribution.nullish().transform((v) => v ?? null),
    cooling: cooling.nullish().transform((v) => v ?? null),
    finalDrive: finalDrive.nullish().transform((v) => v ?? null),
    cylinders: z
      .number()
      .int()
      .min(1)
      .max(16)
      .nullish()
      .transform((v) => v ?? null),
    hasHydraulicClutch: flag,
    hasTurbo: flag,
    hasDirectInjection: flag,
    hasStartStop: flag,
    hasAdblue: flag,
    hasAc: flag,
    hasAirSuspension: flag,
  })
  // The year is the one of the first registration date; null when there is no date (or an implausible one).
  .transform((v) => {
    const fromDate = v.firstRegistrationDate ? Number(v.firstRegistrationDate.slice(0, 4)) : null;
    return { ...v, year: fromDate !== null && fromDate >= 1900 && fromDate <= 2100 ? fromDate : null };
  })
  .transform(cleanSpecs)
  .superRefine((v, ctx) => {
    const problem = specsProblem(v);
    if (problem) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [problem.field],
        message: problem.issue === 'required' ? 'Required for this kind of vehicle' : 'Not possible with the other details',
      });
    }
  });

export const garagePageInput = z.object({ shown: z.boolean() });

export const sellInput = z.object({
  date: isoDate,
  odometer: odometer.nullish().transform((v) => v ?? null),
  price: z
    .number()
    .min(0)
    .max(10_000_000)
    .nullish()
    .transform((v) => v ?? null),
});

export const taskInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    nameFr: optionalText(120),
    intervalKm: z
      .number()
      .int()
      .positive()
      .max(1_000_000)
      .nullish()
      .transform((v) => v ?? null),
    intervalMonths: z
      .number()
      .int()
      .positive()
      .max(600)
      .nullish()
      .transform((v) => v ?? null),
    baselineDate: isoDate.nullish().transform((v) => v ?? null),
    baselineOdometer: odometer.nullish().transform((v) => v ?? null),
    /** The category the owner placed the Task in; empty is 'other'. */
    category: z
      .enum(PART_CATEGORIES)
      .nullish()
      .transform((v) => v ?? null),
    /** Instructions, torque and fluid reminders, standard part codes. */
    notes: optionalText(20_000),
    /** Paused on this Vehicle: no status. */
    switchedOff: z.boolean().default(false),
    /** Reminders hidden; left out by an older app, which keeps the stored value. */
    remindersOff: z.boolean().optional(),
    action: taskAction.default('replace'),
  })
  .refine((t) => t.intervalKm !== null || t.intervalMonths !== null, {
    message: 'An Interval needs a distance, a duration, or both',
    path: ['intervalKm'],
  });

export const taskRemindersInput = z.object({ remindersOff: z.boolean() });

export const copyTasksInput = z.object({ fromVehicleId: z.string().min(1) });

export const mergeTaskInput = z.object({ intoTaskId: z.string().min(1) });

/** For each detail a part depends on, the values it needs; at least one, or no Vehicle could ever have the part. */
const conditions = z.record(z.string(), z.array(z.string().min(1)).min(1, 'Tick at least one value'));

const intervalKm = z
  .number()
  .int()
  .positive()
  .max(1_000_000)
  .nullish()
  .transform((v) => v ?? null);
const intervalMonths = z
  .number()
  .int()
  .positive()
  .max(600)
  .nullish()
  .transform((v) => v ?? null);

/** A change to a built-in part. Without an Interval the built-in one stays; with one, it is the owner's. */
export const catalogueChangeInput = z
  .object({
    conditions,
    removed: z.boolean().default(false),
    /** The owner's own name, category or action for the task; left out keeps the built-in one. */
    name: optionalText(120),
    nameFr: optionalText(120),
    category: z
      .enum(PART_CATEGORIES)
      .nullish()
      .transform((v) => v ?? null),
    action: taskAction.nullish().transform((v) => v ?? null),
    intervalKm: z.number().int().positive().max(1_000_000).nullish(),
    intervalMonths: z.number().int().positive().max(600).nullish(),
  })
  .refine((p) => (p.intervalKm === undefined && p.intervalMonths === undefined) || (p.intervalKm ?? null) !== null || (p.intervalMonths ?? null) !== null, {
    message: 'An Interval needs a distance, a duration, or both',
    path: ['intervalKm'],
  });

export const ownPartInput = z
  .object({
    kind: vehicleKind,
    name: z.string().trim().min(1).max(120),
    nameFr: optionalText(120),
    category: z.enum(PART_CATEGORIES),
    action: taskAction.default('replace'),
    intervalKm,
    intervalMonths,
    conditions,
  })
  .refine((p) => p.intervalKm !== null || p.intervalMonths !== null, {
    message: 'An Interval needs a distance, a duration, or both',
    path: ['intervalKm'],
  });

/** An Item Spec: what one Vehicle takes of a fluid or part. Written to Notion first (desktop only). */
export const itemSpecInput = z.object({
  name: z.string().trim().min(1).max(200),
  typeId: z.string().min(1).nullish().transform((v) => v ?? null),
  specification: optionalText(200),
  oemRef: optionalText(120),
  capacity: optionalText(80),
  quantity: z.number().positive().max(10_000).nullish().transform((v) => v ?? null),
  chosenProductId: z.string().min(1).nullish().transform((v) => v ?? null),
  confirmation: z.enum(['confirmed', 'to_confirm']).nullish().transform((v) => v ?? null),
});

/** A Component Spec: a figure for a component of one Vehicle. Written to Notion first (desktop only). */
export const componentSpecInput = z.object({
  label: z.string().trim().min(1).max(200),
  componentTypeId: z.string().min(1).nullish().transform((v) => v ?? null),
  category: z.enum(PART_CATEGORIES).nullish().transform((v) => v ?? null),
  value: z.string().trim().max(200).default(''),
  unit: optionalText(20),
  source: optionalText(500),
  confirmation: z.enum(['confirmed', 'to_confirm']).nullish().transform((v) => v ?? null),
});

/** A Component Used in a Service, with its brand and variant in the description. Older phones also send a price, a supplier and a link to a Part Spec: those are ignored. */
export const componentUsedInput =z.object({
  description: z.string().trim().min(1).max(200),
  partNumber: optionalText(120),
  quantity,
  unit: partUnit,
  price: unitPrice,
  itemId: z.string().min(8).max(64).nullish(),
  /** Legacy (API 3): a Service queued on a phone before the rename sends partId; read as itemId. */
  partId: z.string().min(8).max(64).nullish(),
  /** The Consumable Type and Product (from the Notion referentials) it was; loose links, kept as sent. */
  consumableTypeId: z.string().min(1).max(64).nullish().transform((v) => v ?? null),
  productId: z.string().min(1).max(64).nullish().transform((v) => v ?? null),
  remember: z.boolean().default(false),
}).transform(({ partId, itemId, ...p }) => ({ ...p, itemId: itemId ?? partId ?? null }));

/** A part or fluid on a Vehicle's items list. */
// An old app may still send "toBuy" (the shopping list moved to Notion): z.object strips unknown keys, so it is ignored, not rejected.
export const vehicleItemInput = z.object({
  name: z.string().trim().min(1).max(200),
  partNumber: optionalText(120),
  unit: partUnit,
  quantity,
  price: unitPrice,
  taskId: z.string().min(1).nullish().transform((v) => v ?? null),
  /** The Item Spec (of the same Vehicle) it is for. Left out when editing, the link is kept; null removes it. An old client's specLineId is stripped. */
  itemSpecId: z.string().min(1).nullish(),
  notes: optionalText(2000),
});

export const serviceInput = z
  .object({
  id: clientId,
  vehicleId: z.string().min(1),
  date: isoDate,
  // Left out when the Service's Tasks are all time-based, or when the owner no longer knows it (the form asks).
  odometer: odometer.nullish().transform((v) => v ?? null),
  taskIds: z.array(z.string().min(1)).default([]),
  // A repair outside the plan has a title and a category instead of Tasks.
  kind: serviceKind.default('maintenance'),
  title: optionalText(120),
  category: z
    .enum(PART_CATEGORIES)
    .nullish()
    .transform((v) => v ?? null),
  notes: optionalText(2000),
  // Services queued on a phone before these existed arrive without them.
  performedBy: performedBy.default('diy'),
  totalCost: z
    .number()
    .min(0)
    .max(1_000_000)
    .nullish()
    .transform((v) => v ?? null),
  componentsUsed: z.array(componentUsedInput).max(100).optional(),
  /** Legacy (API 4): a Service queued before the rename sends partsUsed; read as componentsUsed. */
  partsUsed: z.array(componentUsedInput).max(100).optional(),
})
  .superRefine((s, ctx) => {
    if (s.kind === 'maintenance' && s.taskIds.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['taskIds'], message: 'A Service completes at least one Maintenance Task' });
    }
    if (s.kind === 'repair' && !s.title) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['title'], message: 'A repair needs a title' });
  })
  .transform(({ partsUsed, componentsUsed, ...s }) => ({ ...s, componentsUsed: componentsUsed ?? partsUsed ?? [] }));

export const odometerReadingInput = z.object({
  id: clientId,
  vehicleId: z.string().min(1),
  date: isoDate,
  odometer,
});

export const fillupInput = z
  .object({
    id: clientId,
    vehicleId: z.string().min(1),
    date: isoDate,
    odometer: odometer.nullish().transform((v) => v ?? null),
    litres: z.number().positive(),
    totalPaid: z.number().min(0),
    fullTank: z.boolean().default(true),
    notes: optionalText(1000),
  })
  .superRefine((f, ctx) => {
    const problem = fillupProblem(f);
    if (problem === 'litres') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['litres'], message: `Litres must be between ${FUEL_LIMITS.litresMin} and ${FUEL_LIMITS.litresMax}` });
    } else if (problem === 'totalPaid') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['totalPaid'], message: `Total paid must be at most ${FUEL_LIMITS.totalMax}` });
    } else if (problem === 'pricePerLitre') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['totalPaid'],
        message: `The price per litre must be between ${FUEL_LIMITS.pricePerLitreMin} and ${FUEL_LIMITS.pricePerLitreMax}, check the litres and the amount`,
      });
    }
  });

/** Document details; the file itself is sent alongside as multipart form data. */
export const documentInput = z.object({
  type: documentType,
  title: optionalText(120),
  issueDate: isoDate.nullish().transform((v) => v ?? null),
  expiryDate: isoDate.nullish().transform((v) => v ?? null),
});

export const documentOwner = z.object({ ownerKind: documentOwnerKind, ownerId: z.string().min(1) });

/** A path inside the Proton Drive tree: relative, forward or back slashes, no `..`, no drive letter, no control characters. */
export function isSafeArchivePath(value: string): boolean {
  if (value.length === 0 || value.length > 300) return false;
  if (/^[a-zA-Z]:|^[\\/]/.test(value) || /[\u0000-\u001f<>:"|?*]/.test(value)) return false;
  return value.split(/[\\/]/).every((part) => part.length > 0 && part !== '.' && part !== '..');
}

const archivePath = z.string().trim().refine(isSafeArchivePath, 'Must be a relative folder path without ".." or a drive letter');

/** A Vehicle's Archive folder in Proton Drive; null or empty clears it. */
export const archiveFolderInput = z.object({
  folder: z
    .string()
    .trim()
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || isSafeArchivePath(v), 'Must be a relative folder path without ".." or a drive letter'),
});

/** Where a Receipt's Archive copy was filed; null marks it Pending again. */
export const archivePathInput = z.object({ path: archivePath.nullable() });

export type VehicleKind = z.infer<typeof vehicleKind>;
export type FuelType = z.infer<typeof fuelType>;
export type Transmission = z.infer<typeof transmission>;
export type Drivetrain = z.infer<typeof drivetrain>;
export type Distribution = z.infer<typeof distribution>;
export type FinalDrive = z.infer<typeof finalDrive>;
export type Cooling = z.infer<typeof cooling>;
export type DocumentOwnerKind = z.infer<typeof documentOwnerKind>;
export type DocumentType = z.infer<typeof documentType>;
export type ItemSpecInput = z.infer<typeof itemSpecInput>;
export type ComponentSpecInput = z.infer<typeof componentSpecInput>;
export type SpecGroup = z.infer<typeof specGroup>;
export type PartUnit = z.infer<typeof partUnit>;
export type TaskAction = z.infer<typeof taskAction>;
export type PerformedBy = z.infer<typeof performedBy>;
export type ServiceKind = z.infer<typeof serviceKind>;
export type VehicleInput = z.infer<typeof vehicleInput>;
export type SellInput = z.infer<typeof sellInput>;
export type TaskInput = z.infer<typeof taskInput>;
export type ServiceInput = z.infer<typeof serviceInput>;
export type OdometerReadingInput = z.infer<typeof odometerReadingInput>;
export type FillupInput = z.infer<typeof fillupInput>;
