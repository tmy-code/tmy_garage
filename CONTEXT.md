# TMY Garage

A personal garage logbook for an owner who services their own cars and motorcycles. It rests on five parts: each Vehicle's Profile, its Maintenance Plan, the Service History Log, the Mileage Log, and the Status worked out from the other four.

## Language

**Garage**:
One person's own, isolated collection of Vehicles and their history. Each user of the app has exactly one Garage.
_Avoid_: Account, workspace, fleet

**Vehicle Profile**:
What identifies a Vehicle (car or motorcycle, brand, model, year, VIN, fuel and what it is built with) and its factory specs. A Vehicle's **Ownership** is either owned or sold; a sold Vehicle keeps its full history but has nothing due. Ownership is stored and set by the owner; it is not a Status.
_Avoid_: Car (when meaning any vehicle), bike, asset

**Build**:
What a Vehicle is made of (fuel, gearbox, timing drive, final drive, cooling, options). It picks which Plan Templates seed a new Vehicle's plan.
_Avoid_: Traits, motorisation (in English)

**Item Spec**:
What one Vehicle takes of a fluid or part: grade or specification, OEM reference, capacity and quantity ("Engine oil: 10W-40, 3.2 L", "Front tyre: 120/70 ZR17, 2.5 bar"), with whether it is confirmed. It is of one Consumable Type. A Vehicle Item points at the Item Spec it is for, so the factory figure is shown next to what was bought. Kept in Notion and editable in both places ([ADR 0009](docs/adr/0009-specs-in-both-places-phone-for-logging.md)).
_Avoid_: Spec Line (the retired name for the Fluids and Parts groups), Vehicle Consumable (the old name)

**Component Spec**:
A figure for one Vehicle and one Component Type ("Drain plug torque: 28 Nm"): a value (number or text) with a unit, where it comes from and whether it is confirmed. Kept in Notion and editable in both places. A Notion page pointing at several Vehicles gives one Component Spec each.
_Avoid_: Vehicle Spec, Torque Spec, Spec Line (the retired name for the Torque and Other groups)

### In the French interface

Vehicle → véhicule, Maintenance Task → tâche d'entretien (tâche for short), Catalogue Task → tâche du catalogue (in Notion itself it is a _Tâche d'entretien_), Service → entretien, Odometer Reading → relevé kilométrique, Fill-up → plein, Top-up → appoint, Full tank → plein complet, Consumption → consommation, Due Date → échéance, Interval → intervalle, Item Spec → spécification d'article, Component Spec → spécification de composant, Vehicle Item → article (une pièce ou un fluide), Achat → achat, Build → motorisation, Plan Template → modèle de tâche, Document → document, Performed by → réalisé par, Total cost → coût total.

## Maintenance Plan

**Maintenance Plan**:
All of one Vehicle's Maintenance Tasks (the "Plan" tab, _plan d'entretien_). A Repair is "outside the plan" when it ticks no Task. It is not a Plan Template (a seed, shared by every Vehicle) and not a Plan page (one row in Notion).
_Avoid_: Schedule, Plan (bare, when meaning the Notion page)

**Maintenance Task**:
A recurring job defined for one Vehicle, named for what is to be done ("Change engine oil and filter", "Lubricate the chain"), with an Action, an Interval, a Category and Notes. A Vehicle's Tasks are its own: it can add, edit, remove or switch off them, except a Task that follows a Catalogue Task: Notion owns its name, Action, Intervals and notes, so the app cannot edit or remove it (the sync pauses or unlinks it instead). The owner still sets when it was last done, switches it off and, unless the Catalogue Task has one, chooses its Category. A Task comes from a Plan Template, from a Catalogue Task, or from the owner. A switched-off Task is paused: no Due Date.
_Avoid_: Job, service item, schedule entry

**Action**:
What a Task does to its part: Replace, Inspect, Clean or Adjust.

**Category**:
The group a Task or Plan Template is listed under: Engine, Transmission, Braking system, Chassis, Electrical, Cooling & Climate, and Other for what fits none. Any Task can be placed in any Category.
_Avoid_: Type, group, section

**Interval**:
How often a Task recurs: a distance only, a time only, or both, in which case it is due at whichever comes first.
_Avoid_: Frequency, period

**Task Notes**:
Free text on a Task: instructions, torque values, fluid reminders, standard part codes, links.
_Avoid_: Workshop notes, procedure

**Plan Template**:
A built-in or owner-made task (name, Action, Category, Interval, and the Build details it applies to) edited in Settings. A new Vehicle gets the Templates that fit its Build as its starting plan; changing a Template never changes a Vehicle that exists. "Add missing tasks from templates" gives an existing Vehicle the ones it lacks. Once the Notion catalogue has any Catalogue Task, Plan Templates stop seeding Vehicles and the Catalogue Tasks decide instead.
_Avoid_: Catalogue, Standard Part, schedule

## History

**Service**:
One occasion on which one or more Tasks were done on a Vehicle, on a date and at an odometer reading (optional when all its Tasks are time-based, or when the owner no longer knows it: it is then estimated from the Mileage Log to work out the Due Date, never stored). It records who did it (Performed by: DIY, Independent garage or Dealership), the Total cost of parts and labour in one amount, the components used, notes, and a receipt. Logging a Service restarts the count of each Task it did.
_Avoid_: Maintenance (as a noun for an occasion), visit, session, intervention (the last one is only the Notion journal's word, see "Notion journal")

**Repair**:
A Service outside the plan: a title and a Category instead of Tasks (a Task can still be ticked if one was done too). It never changes a Status.
_Avoid_: Fix, breakdown

**Service logging**:
Turning what the owner entered for a Service into the Service as stored: the checks (a Repair needs a title, a maintenance Service needs a Task), the Tasks that always come with a ticked one, and which Component Used lines go on the Vehicle's items list. One rule set, shared by the server and by the phone's queued view, so a Service shown offline matches what the server will keep.
_Avoid_: Service validation (it covers more than checks)

**Component Used**:
A line of a Service naming what went in, with brand and variant ("Motul 7100 10W-40"), a part number, a quantity in pieces or litres and the price paid per unit. It is a copy: the Service keeps it as logged, even if the Vehicle Item it was picked from changes. On screen it is an **item** too (articles utilisés), the same word as the Vehicle Item it is usually picked from.
_Avoid_: Part Used, Part Spec, Element

**Vehicle Item**:
A part or fluid bought for one Vehicle ("Motul 7100 10W-40", "Mann HU 7008 z"), with its part number, unit, usual quantity and price per unit, and optionally the Task it is bought for and the Item Spec it is for. The owner picks from the Vehicle's items when logging a Service. Not the same as an Item Spec, which is the factory figure: the item only points at it, so the figure is shown next to what was bought.
On screen it is an **item** (article in French), so the word covers fluids as well as parts.
_Avoid_: Vehicle Part (old name), Catalogue (that word is for the Plan Templates), stock, inventory, wishlist, shopping list

**Achat**:
A line of the owner's Notion Achats database: a date, an article (a vehicle's consumable line), optionally a product, quantity, price and shop. The app only reads it. A required consumable is Bought when an Achat of its line is dated after the Task was last done, otherwise To buy.
_Avoid_: Purchase (the removed app log), order, expense

**Deal**:
An offer the owner found online for a Vehicle Item while looking for a good price: a link, a price, a shop and the day it was checked. It is not an Achat: buying it is recorded in the owner's Notion Achats database.
_Avoid_: Offer, quote, bargain

**Items section**:
The garage-wide place in the app that lists the Vehicle Items of every Vehicle together, filterable by Vehicle. Each item still belongs to exactly one Vehicle.

**Receipt**:
The photo or PDF of the invoice attached to a Service. Added on the desktop only; the phone shows it. It is kept in the app and also filed in the owner's Proton Drive (its Archive copy). It never goes to Notion.
_Avoid_: Invoice (as a record), paper

**Archive copy**:
The copy of a Receipt filed in the owner's Proton Drive, in the Vehicle's Archive folder. A Receipt is either Filed (its Archive copy exists) or Pending (the copy could not be made yet). Deleting a Receipt in the app never removes its Archive copy.
_Avoid_: Backup, upload

**Archive folder**:
The place in the owner's Proton Drive tree (numbered by the Johnny Decimal index, JDex) where a Vehicle's Receipts are filed: the Vehicle's own folder, then its `Entretien` folder. Each Vehicle names its own folder explicitly.
_Avoid_: Proton path

**Fill-up**:
One visit to the pump: the date, the litres, the total paid and, if noted, the odometer. It is either a full tank or a top-up. The price per litre is worked out from the total paid and the litres, never typed.
_Avoid_: Refuel, fuel entry

**Top-up**:
A Fill-up that does not fill the tank. It gives no consumption of its own: its litres count towards the next full tank.

**Full tank**:
A Fill-up that fills the tank. Two full tanks with a known odometer give the Consumption of the stretch between them.

**Consumption**:
Litres used per 100 km over a stretch between two full tanks, and its average over all stretches (all litres over all kilometres). Always worked out, never stored.
_Avoid_: Mileage (that word is for distance), efficiency

**Odometer Reading**:
The distance on a Vehicle's odometer on a date, logged at any time. A Service or a Fill-up may record one too. Together they form the Mileage Log.
_Avoid_: Mileage entry, km log

**Mileage Log**:
A Vehicle's dated odometer values (readings, Services and Fill-ups). It gives the current mileage and the average distance per day, which turns a distance Interval into a forecast date.

## Status

**Due Date**:
When a Task must next be done: the earlier of its time-based date and the date the Vehicle is projected to reach its distance-based point, given the Mileage Log.
_Avoid_: Deadline, next service

**Status**:
Worked out from the plan, the history and the mileage, never stored: Overdue when the Interval is used up, Due soon when 10% of the Interval (by distance or by time) or less is left, On track otherwise. A Task never done has no record yet; a switched-off one is Paused. Status belongs to a Maintenance Task only.
_Avoid_: Status (bare) for a Vehicle's Ownership or for a Confirmation: those are stored, this is never stored.

**Confirmation**:
Whether a figure kept in Notion is settled: confirmed, or still to confirm. It is set by the owner in Notion, shown as a badge, and carried by a Component Spec and by an Item Spec. It says nothing about due dates.
_Avoid_: Status

**Todoist task**:
The task the app creates in the owner's Todoist when a Maintenance Task becomes Due soon or Overdue, dated with its Due Date. The app moves the date when the estimate changes and completes it once the job is logged.
_Avoid_: Reminder, alert

## Notion reference data

The owner keeps the referentials in Notion; the app copies them and keeps them read-only, except the specs ([ADR 0009](docs/adr/0009-specs-in-both-places-phone-for-logging.md), [ADR 0007](docs/adr/0007-two-way-notion-sync.md)). French is the words used in Notion.

**Catalogue Task** (_Tâche d'entretien_ in Notion, _tâche du catalogue_ in the app):
A task of the Notion catalogue: what to do, whether it is an inspection or a replacement, the Equipment a Vehicle needs for it to apply, its default Intervals, and what it needs (Consumable Types, Component Types, Tools, instructions). A Maintenance Task that follows one is owned by Notion for its name, Action, Intervals and notes.
_Avoid_: Template (that is the built-in Plan Template)

**Component Type** (_Type de composant_):
A kind of component a task works on (a drain plug, a caliper bolt), to which a Vehicle's Component Specs are attached.

**Consumable Type** (_Type de consommable_):
A kind of fluid or part that gets used up (engine oil, oil filter, brake pads). Each has a Family (fluid or part). What a Vehicle takes of one is its Item Spec.

**Product** (_Produit_):
A brand-name item of a Consumable Type, with a reference, supplier and a default price (not an Achat).
_Avoid_: Part (that is a Vehicle Item, the app's own list)

**Tool** (_Outil_):
Something used for a job, with a size or capacity and whether the owner has it.

**Equipment** (_Équipements_):
The tags the owner puts on a Vehicle in Notion (e.g. "Transmission chaîne", "ABS"). A Catalogue Task applies to a Vehicle when every tag of its "Applicable si" is among the Vehicle's Equipment; a task with no tag applies to every Vehicle.

**Required consumable** (_Consommable requis_):
A Consumable Type that a ticked replacement Task needs, shown on the Service screen with this Vehicle's own sheet (specification, OEM reference, capacity, quantity) and a picker for the Product used. Picking one fills in the line, which stays editable and keeps the type and the product. An inspection shows none.

**Plan page** (_Plan_, a row of the _Plans d'entretien_ database):
The Notion page that ties one Vehicle to one Catalogue Task, with optional Intervals of its own and the last time the task was done ("Dernier fait"). The sync creates it for a derived Task and keeps "Dernier fait" up to date.

### Notion journal

Unlike the referentials above, the journal flows the other way: the app writes it to Notion and Notion never changes it. These are the words of the owner's Notion databases only; in the app and its screens they are Service, Task done and Component Used.

**Entretien** (Notion journal):
A Service as it appears in the Notion journal (the _Entretiens_ database, called _Séances_ until 2026-11): its date, odometer, who did the work and whether it was maintenance or a repair. Nothing else of the Service leaves the NAS. "Entretien" is also the French word the screens use for a Service.
_Avoid_: Séance, Session (old names)

**Intervention**:
One Task done in one Entretien (a Service and a Task it did), with its Action (check or replacement) and, when it has them, its catalogue task and its Plan page. A Repair that ticked no Task has an Entretien with no Interventions; a Task done in two Services gives two Interventions.
_Avoid_: Task (that is the Vehicle's recurring job, which is not tied to one occasion)

**Consumable used** (_Consommable utilisé_):
A Component Used as it appears in the Notion journal, linked to the Intervention it belongs to, if any.

## Other

**Phone**:
The Android app. It records Services, Odometer Readings and Fill-ups, can hide a Task's reminders, and shows everything else read-only. Receipts are added on the desktop.

**Desktop**:
The web app in a browser, plus Notion. It edits everything else (Vehicle Profile, Plan, Item Specs, Component Specs, Vehicle Items, Templates, Settings) and can still log Services, Odometer Readings and Fill-ups. The split follows the platform, not the screen width.

**Document**:
A stored file (PDF or photo) attached to a Service as its Receipt.
