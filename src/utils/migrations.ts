// src/utils/migrations.ts
// Migrations idempotentes exécutées au démarrage du serveur.
// Permet d'ajouter de nouvelles tables/colonnes sans avoir à lancer
// du SQL manuellement sur Railway. Toutes les commandes utilisent
// IF NOT EXISTS pour être rejouables sans risque.

import { prisma } from '../config/database';
import { logger } from './logger';

// ─── Seeder inline pour les templates de tâches Viewbox ───
// Idempotent : ne fait rien si la table contient déjà des catégories.
const TASK_TEMPLATES_SEED: Array<{ name: string; icon: string; color: string; phase?: string; tasks: string[] }> = [
  { name: 'To Do', icon: '📋', color: '#5a6275', tasks: [
    'Team - Dismantling',
    'Preparation material from delivery note',
  ]},
  { name: 'PRE-PROD', icon: '📐', color: '#4895ef', tasks: [
    'Briefing SHEET from SALES',
    'Preparation of all packing list',
    'Packing list for warehouse team',
    'Site Visit ( Verify faisability on site)',
    'Boarding solution',
    'Analyse packing list',
    'Buy missing material',
    'Briefing team',
    'Briefing PP with all informations',
    'Create Whats app group',
  ]},
  { name: 'Booking Supplier', icon: '📞', color: '#9b59b6', tasks: [
    'Organise transport TRUCK',
    'Book SM',
    'Book accomodation SM',
    'Book Transport SM',
    'Rent Forklift',
    'Book team',
    'Rent Manitou ROTO',
    'Rent Scisor Lift',
    'Book CRANE',
    'Book Accomodation team',
  ]},
  { name: 'Warehouse Preparation', icon: '📦', color: '#f4a261', tasks: [
    'Loading truck',
  ]},
  { name: 'Installation', icon: '🏗️', color: '#e63946', phase: 'installation', tasks: [
    'GENERAL TASK',
    'TMPL - Electricity',
    'Unload Tautliner with Forklift On Site',
    'Levelling and Laser work on site',
    'Unload Flatbed truck on site with crane',
    'UNIT',
    'Placing Facade elements',
    'Placement of inner Ceilings',
    'Placement of vinyl floor',
    'Placement of Vinyl click hard floor',
    'Handover with the client',
    'Interior or exterior Staircase',
    'Terraces and Unit',
  ]},
  { name: 'Dismantling', icon: '🔨', color: '#f4a261', phase: 'dismantling', tasks: [
    'Unloading of rack and tools and reorganisation of racks',
    'Remove Decoration and interior material',
    'Remove facade Elements',
    'Remove external or internal staircase',
    'Flat Packing With crane UNIT',
    'Remove terraces Unit and Handrails',
    'Loading FlatBED',
    'Loading Tautliner',
    'Cleaning SITE',
    'HANDHOVER Client to end of event',
    'GENERAL DISMANTLING TASK',
  ]},
  { name: 'Come Back Warehouse', icon: '🏠', color: '#2dc653', tasks: [
    'Dismounting',
    'Unloading truck in warehouse',
    'Verification of return material',
  ]},
];

async function seedTaskTemplatesIfEmpty(): Promise<void> {
  try {
    const cats = await (prisma as any).taskCategory.findMany();
    const tplCount = await (prisma as any).taskTemplate.count();

    if (cats.length === 0) {
      // Cas 1 : tout vide → seed complet
      logger.info('[seed] task templates : base vide, import complet...');
      for (let i = 0; i < TASK_TEMPLATES_SEED.length; i++) {
        const cat = TASK_TEMPLATES_SEED[i];
        const created = await (prisma as any).taskCategory.create({
          data: { name: cat.name, icon: cat.icon, color: cat.color, sortOrder: i, isActive: true },
        });
        for (let j = 0; j < cat.tasks.length; j++) {
          await (prisma as any).taskTemplate.create({
            data: {
              categoryId: created.id, title: cat.tasks[j],
              durationHours: 8, priority: 'normal', phase: cat.phase || null,
              sortOrder: j, isActive: true,
            },
          });
        }
        logger.info(`[seed]   → ${cat.name} (${cat.tasks.length} tâches)`);
      }
      logger.info('[seed] ✅ Templates Viewbox importés en base');
      return;
    }

    if (tplCount === 0) {
      // Cas 2 : catégories OK mais templates vides (bug categoryId historique).
      // → re-seeder les templates en mappant par nom de catégorie.
      logger.info(`[seed] task templates : ${cats.length} catégorie(s) OK mais 0 templates, re-seed des templates...`);
      let totalCreated = 0;
      const catsByName: Record<string, any> = {};
      cats.forEach((c: any) => { catsByName[c.name] = c; });

      for (let i = 0; i < TASK_TEMPLATES_SEED.length; i++) {
        const seedCat = TASK_TEMPLATES_SEED[i];
        let cat = catsByName[seedCat.name];
        if (!cat) {
          // Catégorie pas trouvée → on la crée
          cat = await (prisma as any).taskCategory.create({
            data: { name: seedCat.name, icon: seedCat.icon, color: seedCat.color, sortOrder: cats.length + i, isActive: true },
          });
          catsByName[seedCat.name] = cat;
        }
        for (let j = 0; j < seedCat.tasks.length; j++) {
          await (prisma as any).taskTemplate.create({
            data: {
              categoryId: cat.id, title: seedCat.tasks[j],
              durationHours: 8, priority: 'normal', phase: seedCat.phase || null,
              sortOrder: j, isActive: true,
            },
          });
          totalCreated++;
        }
      }
      logger.info(`[seed] ✅ ${totalCreated} template(s) recréé(s) sur les catégories existantes`);
      return;
    }

    logger.info(`[seed] task templates : ${cats.length} catégorie(s) et ${tplCount} template(s) en base, seed sauté`);
  } catch (err: any) {
    logger.error(`[seed] échec d'import des templates : ${err.message || err}`);
  }
}

export async function runStartupMigrations() {
  // VEM Chantier en premier : colonnes de users / project_team lues à chaque connexion (additif, rapide)
  await migrateChantier();
  try {
    // ─── Table "briefings" ───
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "briefings" (
        "id"         TEXT         NOT NULL,
        "project_id" TEXT         NOT NULL,
        "title"      TEXT,
        "slides"     JSONB        NOT NULL DEFAULT '[]'::jsonb,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "briefings_pkey" PRIMARY KEY ("id")
      );
    `);

    // Doublons éventuels (project_id) avant d'ajouter la contrainte unique ci-dessous
    // — on garde la ligne la plus récente et on supprime les autres.
    try {
      await prisma.$executeRawUnsafe(`
        DELETE FROM "briefings" b
        USING "briefings" b2
        WHERE b."project_id" = b2."project_id"
          AND b."id" <> b2."id"
          AND (b."updated_at", b."id") < (b2."updated_at", b2."id");
      `);
    } catch (e: any) {
      logger.warn(`[migration] dédoublonnage briefings : ${e.message}`);
    }

    // Ancienne contrainte d'unicité (1 briefing par projet) — obsolète : le schéma
    // Prisma actuel et les routes permettent plusieurs briefings par projet.
    // On la supprime : sa présence en base faisait échouer "prisma db push" (Postgres
    // refuse de DROP INDEX sur un index qui porte une contrainte, il faut DROP CONSTRAINT),
    // ce qui bloquait tout redémarrage du serveur.
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "briefings" DROP CONSTRAINT IF EXISTS "briefings_project_id_key";
      `);
    } catch (e: any) {
      logger.warn(`[migration] drop contrainte unique briefings.project_id : ${e.message}`);
    }

    // Clé étrangère vers projects
    try {
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'briefings_project_id_fkey') THEN
            ALTER TABLE "briefings"
              ADD CONSTRAINT "briefings_project_id_fkey"
              FOREIGN KEY ("project_id") REFERENCES "projects"("id")
              ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
        END $$;
      `);
    } catch (e: any) {
      logger.warn(`[migration] FK briefings.project_id : ${e.message}`);
    }

    // ─── Colonnes "carte d'identité" sur users ───
    for (const col of [
      'birth_date', 'birth_place', 'nationality',
      'id_number', 'national_number', 'id_expiry', 'team_group_id'
    ]) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "${col}" TEXT;`
      );
    }

    // ─── Forcer le type TEXT sur les colonnes de date carte d'identité ───
    // Le schéma Prisma déclare ces champs en String?, mais en base elles peuvent
    // exister en type "date" (issu d'une ancienne version du schéma). Prisma envoie
    // alors un format binaire incompatible → erreur 22P03 sur bind parameter N.
    // ALTER TYPE TEXT USING ::text fonctionne pour DATE → TEXT et est un no-op si
    // la colonne est déjà TEXT.
    for (const col of ['birth_date', 'id_expiry']) {
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "users" ALTER COLUMN "${col}" TYPE TEXT USING "${col}"::text;`
        );
        logger.info(`[migration] users.${col} forcé en TEXT`);
      } catch (e: any) {
        logger.warn(`[migration] conversion ${col} : ${e.message}`);
      }
    }

    // ─── Valeurs d'enum UserRole manquantes ───
    // ALTER TYPE ADD VALUE doit être hors transaction → on tente une par une et on log les échecs.
    for (const val of ['sales_engineer', 'installer']) {
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS '${val}';`
        );
      } catch (e: any) {
        logger.warn(`[migration] enum value "${val}" : ${e.message}`);
      }
    }

    // ─── Table "team_bookings" (transport + hôtel par membre+projet) ───
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "team_bookings" (
        "id"                TEXT NOT NULL PRIMARY KEY,
        "project_id"        TEXT NOT NULL,
        "user_id"           TEXT NOT NULL,
        "phase"             TEXT NOT NULL,
        "on_site_start"     TIMESTAMP NOT NULL,
        "on_site_end"       TIMESTAMP NOT NULL,
        "outbound_mode"     TEXT,
        "outbound_date"     TIMESTAMP,
        "outbound_details"  TEXT,
        "return_mode"       TEXT,
        "return_date"       TIMESTAMP,
        "return_details"    TEXT,
        "hotel_name"        TEXT,
        "hotel_address"     TEXT,
        "hotel_checkin"     TIMESTAMP,
        "hotel_checkout"    TIMESTAMP,
        "hotel_notes"       TEXT,
        "notes"             TEXT,
        "created_at"        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    // FK avec CASCADE pour bien nettoyer si on supprime un projet ou un user
    await prisma.$executeRawUnsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'team_bookings_project_id_fkey') THEN
          ALTER TABLE "team_bookings" ADD CONSTRAINT "team_bookings_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'team_bookings_user_id_fkey') THEN
          ALTER TABLE "team_bookings" ADD CONSTRAINT "team_bookings_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
        END IF;
      END $$;
    `);
    // Index pour les lookups par date (dashboard calendrier)
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "team_bookings_on_site_idx" ON "team_bookings" ("on_site_start", "on_site_end");
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "team_bookings_project_idx" ON "team_bookings" ("project_id");
    `);

    // ─── Table "hotel_bookings" + lien N-N avec users ───
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "hotel_bookings" (
        "id"            TEXT NOT NULL PRIMARY KEY,
        "project_id"    TEXT NOT NULL,
        "phase"         TEXT NOT NULL,
        "hotel_name"    TEXT NOT NULL,
        "hotel_address" TEXT,
        "checkin"       TIMESTAMP NOT NULL,
        "checkout"      TIMESTAMP NOT NULL,
        "reference"     TEXT,
        "notes"         TEXT,
        "created_at"    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "hotel_booking_occupants" (
        "id"               TEXT NOT NULL PRIMARY KEY,
        "hotel_booking_id" TEXT NOT NULL,
        "user_id"          TEXT NOT NULL,
        "created_at"       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "hotel_booking_occupants_unique" UNIQUE ("hotel_booking_id", "user_id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'hotel_bookings_project_id_fkey') THEN
          ALTER TABLE "hotel_bookings" ADD CONSTRAINT "hotel_bookings_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'hotel_booking_occupants_hotel_booking_id_fkey') THEN
          ALTER TABLE "hotel_booking_occupants" ADD CONSTRAINT "hotel_booking_occupants_hotel_booking_id_fkey"
            FOREIGN KEY ("hotel_booking_id") REFERENCES "hotel_bookings"("id") ON DELETE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'hotel_booking_occupants_user_id_fkey') THEN
          ALTER TABLE "hotel_booking_occupants" ADD CONSTRAINT "hotel_booking_occupants_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
        END IF;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "hotel_bookings_dates_idx" ON "hotel_bookings" ("checkin", "checkout");
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "hotel_bookings_project_idx" ON "hotel_bookings" ("project_id");
    `);

    // ─── Colonnes "lieu de chargement / déchargement" sur trucks ───
    // Stockent le libellé final affiché (ex: "Entrepôt Tubize", "Brussels Expo, ...")
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "loading_location" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "unloading_location" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "warehouse_task_id" TEXT;
    `);

    // ─── Valeurs d'enum ProjectStatus manquantes (workflow devis/préparation/...) ───
    for (const val of ['quote_to_validate', 'quote_validated', 'handover_ok']) {
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS '${val}';`
        );
      } catch (e: any) {
        logger.warn(`[migration] ProjectStatus value "${val}" : ${e.message}`);
      }
    }
// ─── handovers.custom_fields : champs custom du modal d'édition ───
  await prisma.$executeRawUnsafe(`
    ALTER TABLE handovers ADD COLUMN IF NOT EXISTS custom_fields JSONB;
  `);
  logger.info('[migration] handovers.custom_fields ajoutée si absente');
    // ─── Corriger contraintes NOT NULL incohérentes avec le schéma Prisma ───
    // entry_time de daily_report_entries : le schéma dit nullable mais la DB
    // a été créée avec NOT NULL → DROP NOT NULL (no-op si déjà nullable).
    try {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "daily_report_entries" ALTER COLUMN "entry_time" DROP NOT NULL;`
      );
    } catch (e: any) {
      logger.warn(`[migration] daily_report_entries.entry_time : ${e.message}`);
    }

    // ─── Colonne "stage" sur tasks (catégorie/étape héritée du template) ───
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "stage" TEXT;
    `);

    // ─── Colonnes manquantes sur task_categories ───
    // Prisma s'attend à ces colonnes mais elles n'avaient jamais été créées en base.
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_categories" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_categories" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT TRUE;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_categories" ADD COLUMN IF NOT EXISTS "description" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_categories" ADD COLUMN IF NOT EXISTS "icon" TEXT NOT NULL DEFAULT '📋';
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_categories" ADD COLUMN IF NOT EXISTS "color" TEXT NOT NULL DEFAULT '#4895ef';
    `);

    // ─── Colonnes manquantes sur task_templates ───
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT TRUE;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "durationHours" DOUBLE PRECISION NOT NULL DEFAULT 4;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "priority" TEXT NOT NULL DEFAULT 'normal';
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "description" TEXT;
    `);
    // categoryId — colonne MANQUANTE qui plantait tout depuis le début.
    // On la met en NULL d'abord ; le seed (plus bas) y mettra des valeurs valides.
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "categoryId" TEXT;
    `);
    // Nettoyer les anciens templates orphelins (sans categoryId valide).
    await prisma.$executeRawUnsafe(`
      DELETE FROM "task_templates" WHERE "categoryId" IS NULL;
    `);
    logger.info('[migration] task_templates.categoryId ajoutée si absente + orphelins purgés');

    // ─── FIX colonne orpheline "category_id" (snake_case) sur task_templates ───
    // Héritée d'un ancien schéma Prisma qui avait @map("category_id") sur ce champ.
    // Aujourd'hui le schéma n'a plus de @map donc Prisma écrit dans "categoryId" (camelCase),
    // et l'orpheline reste vide → sa contrainte NOT NULL bloquait TOUS les inserts.
    // On la drop carrément pour faire propre (le contenu utile est dans "categoryId").
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "task_templates" DROP COLUMN IF EXISTS "category_id";
      `);
      logger.info('[migration] task_templates.category_id (colonne orpheline) supprimée');
    } catch (e: any) {
      // Si DROP échoue (FK ou autre), on tente au moins de retirer le NOT NULL
      logger.warn(`[migration] DROP category_id échoué (${e.message}), tentative DROP NOT NULL...`);
      try {
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "task_templates" ALTER COLUMN "category_id" DROP NOT NULL;
        `);
        logger.info('[migration] task_templates.category_id : NOT NULL retiré');
      } catch (e2: any) {
        logger.warn(`[migration] DROP NOT NULL category_id : ${e2.message}`);
      }
    }

    // ─── Table "client_visits" (rapport de visite client = contenant de N points) ───
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "client_visits" (
        "id"            TEXT         NOT NULL,
        "project_id"    TEXT         NOT NULL,
        "client_id"     TEXT,
        "title"         TEXT         NOT NULL,
        "visit_date"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "notes"         TEXT,
        "created_by_id" TEXT,
        "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "client_visits_pkey" PRIMARY KEY ("id")
      );
    `);
    // Clé étrangère vers projects
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_visits_project_id_fkey') THEN
          ALTER TABLE "client_visits"
            ADD CONSTRAINT "client_visits_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_visits_client_id_fkey') THEN
          ALTER TABLE "client_visits"
            ADD CONSTRAINT "client_visits_client_id_fkey"
            FOREIGN KEY ("client_id") REFERENCES "clients"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$;
    `);

    // Colonne visit_id sur client_remarks (pour rattacher à une visite)
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "client_remarks" ADD COLUMN IF NOT EXISTS "visit_id" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_remarks_visit_id_fkey') THEN
          ALTER TABLE "client_remarks"
            ADD CONSTRAINT "client_remarks_visit_id_fkey"
            FOREIGN KEY ("visit_id") REFERENCES "client_visits"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);

    // ─── Supprimer la contrainte unique sur (project_id, report_date) ───
    // Le métier permet désormais plusieurs rapports par projet et par date.
    // On supprime dynamiquement n'importe quelle contrainte unique sur ces deux
    // colonnes sans présumer du nom exact (Prisma peut générer .._key ou autre).
    try {
      await prisma.$executeRawUnsafe(`
        DO $$
        DECLARE c_name text;
        BEGIN
          SELECT conname INTO c_name
          FROM pg_constraint
          WHERE conrelid = 'daily_reports'::regclass
            AND contype = 'u'
          LIMIT 1;
          IF c_name IS NOT NULL THEN
            EXECUTE 'ALTER TABLE "daily_reports" DROP CONSTRAINT ' || quote_ident(c_name);
            RAISE NOTICE 'Dropped unique constraint %', c_name;
          END IF;
        END $$;
      `);
      logger.info('[migration] contrainte unique daily_reports (project_id, report_date) supprimée si présente');
    } catch (e: any) {
      logger.warn(`[migration] drop unique daily_reports : ${e.message}`);
    }

    // ─── Colonnes "Notes complémentaires" sur projects ───
    // Permet de saisir des notes globales / installation / démontage depuis
    // l'onglet Infos du projet, et de les afficher dans le Rapport IA.
    // Ces colonnes correspondent aux champs Prisma : scope, installNotes (→ install_notes), dismantleNotes (→ dismantle_notes)
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "scope" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "install_notes" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "dismantle_notes" TEXT;
    `);
    logger.info('[migration] projects : scope / install_notes / dismantle_notes ajoutées si absentes');

    // ─── Colonnes "createdAt" / "updatedAt" sur task_categories et task_templates ───
    // Prisma s'attend à ces colonnes (présentes dans le schéma) mais elles n'avaient
    // peut-être jamais été créées en base sur de vieilles installations.
    // NB : Prisma ne map pas createdAt → created_at ici (pas de @map), donc on garde le PascalCase.
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_categories" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
    `);
    logger.info('[migration] task_categories / task_templates : createdAt/updatedAt ajoutées si absentes');

    // ─── Colonnes "pièces jointes" sur team_bookings et hotel_bookings ───
    // Permet d'attacher un PDF/image (billet, voucher, confirmation hôtel) à un booking.
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "team_bookings" ADD COLUMN IF NOT EXISTS "attachment_url" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "team_bookings" ADD COLUMN IF NOT EXISTS "attachment_name" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "team_bookings" ADD COLUMN IF NOT EXISTS "attachment_public_id" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "hotel_bookings" ADD COLUMN IF NOT EXISTS "attachment_url" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "hotel_bookings" ADD COLUMN IF NOT EXISTS "attachment_name" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "hotel_bookings" ADD COLUMN IF NOT EXISTS "attachment_public_id" TEXT;
    `);
    logger.info('[migration] team_bookings / hotel_bookings : colonnes attachment ajoutées si absentes');

    // ─── Colonne "phase" sur project_team ───
    // 'installation' = membre uniquement à l'install, 'dismantling' = uniquement au démontage,
    // 'both' (défaut, compatible avec l'existant) = présent sur les deux phases.
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "project_team" ADD COLUMN IF NOT EXISTS "phase" TEXT NOT NULL DEFAULT 'both';
    `);
    logger.info('[migration] project_team.phase ajoutée si absente');

    // ─── Colonne "sort_order" sur projects (drag-and-drop dans le Gantt) ───
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "sort_order" INTEGER NOT NULL DEFAULT 0;
    `);
    logger.info('[migration] projects.sort_order ajoutée si absente');
// ─── handovers.scope_of_work : étendue des travaux éditable ───
  await prisma.$executeRawUnsafe(`
    ALTER TABLE handovers ADD COLUMN IF NOT EXISTS scope_of_work TEXT;
  `);
  logger.info('[migration] handovers.scope_of_work ajoutée si absente');
    // ─── handovers : token de signature client (single-use) ───
  await prisma.$executeRawUnsafe(`
    ALTER TABLE handovers 
      ADD COLUMN IF NOT EXISTS signature_token TEXT,
      ADD COLUMN IF NOT EXISTS signature_token_used BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS signature_token_created_at TIMESTAMP;
  `);
  logger.info('[migration] handovers : colonnes signature_token ajoutées si absentes');
  // ─── Clients : colonne vat + table client_contacts ───
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "vat" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "client_contacts" (
        "id"          TEXT          NOT NULL,
        "client_id"   TEXT          NOT NULL,
        "name"        TEXT          NOT NULL,
        "role"        TEXT,
        "email"       TEXT,
        "phone"       TEXT,
        "notes"       TEXT,
        "is_primary"  BOOLEAN       NOT NULL DEFAULT FALSE,
        "sort_order"  INTEGER       NOT NULL DEFAULT 0,
        "created_at"  TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"  TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "client_contacts_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "client_contacts_client_id_idx" ON "client_contacts"("client_id");
    `);
    // Foreign key (idempotent : on ignore l'erreur si déjà créée)
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "client_contacts"
          ADD CONSTRAINT "client_contacts_client_id_fkey"
          FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
      `);
    } catch (_e) { /* FK déjà présente */ }
    logger.info('[migration] clients.vat + table client_contacts créées si absentes');

    // ─── Table app_settings (key/value globaux) ───
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "app_settings" (
        "key"        TEXT          NOT NULL,
        "value"      JSONB         NOT NULL,
        "updated_at" TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
      );
    `);
    logger.info('[migration] table app_settings créée si absente');

    logger.info('✅ Migrations de démarrage OK');

    // ─── DIAGNOSTIC : qu'y a-t-il réellement en base ? ───
    // Ces logs nous montreront sans ambiguïté quelles colonnes existent sur
    // la table users (et avec quels types), et quelles valeurs sont actuellement
    // dans l'enum UserRole. Indispensable pour cibler une erreur 22P03.
    try {
      const cols = await prisma.$queryRawUnsafe(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'users' ORDER BY ordinal_position;`
      ) as Array<{ column_name: string; data_type: string }>;
      logger.info(`[diag] colonnes users : ${cols.map(c => `${c.column_name}=${c.data_type}`).join(', ')}`);

      const enumVals = await prisma.$queryRawUnsafe(
        `SELECT enumlabel FROM pg_enum WHERE enumtypid = (SELECT oid FROM pg_type WHERE typname = 'UserRole') ORDER BY enumsortorder;`
      ) as Array<{ enumlabel: string }>;
      logger.info(`[diag] UserRole enum : ${enumVals.map(e => e.enumlabel).join(', ')}`);
    } catch (e: any) {
      logger.warn(`[diag] échec lecture méta : ${e.message}`);
    }

    // Forcer Prisma à rafraîchir ses métadonnées internes (notamment les enums
    // qu'on vient potentiellement d'enrichir). Sans ça, Prisma garde en cache
    // les valeurs d'enum connues à la connexion initiale et envoie un format
    // binaire obsolète → erreur 22P03 "incorrect binary data format" sur les
    // nouvelles valeurs (ex: sales_engineer / installer).
    try {
      await prisma.$disconnect();
      logger.info('🔄 Prisma reconnecté pour rafraîchir les métadonnées');
    } catch (e: any) {
      logger.warn(`[migration] reconnexion Prisma échouée : ${e.message}`);
    }

    // Seed des templates de tâches Viewbox (idempotent : ne s'exécute que si la
    // table task_categories est vide). Permet à l'admin de modifier/ajouter des
    // catégories et des tâches depuis l'onglet Templates Tâches.
    await seedTaskTemplatesIfEmpty();
  } catch (err) {
    logger.error('❌ Erreur lors des migrations de démarrage :', err);
    // On ne plante pas le serveur pour autant — il pourra démarrer même si la migration échoue.
  }
  // ─── Briefing : ajouter studio_slides + migrer les anciens briefings v2 ───
await prisma.$executeRawUnsafe(`
  ALTER TABLE briefings ADD COLUMN IF NOT EXISTS studio_slides JSONB;
`);
// Pour tout briefing dont slides est un objet v2 (Studio) → on déplace dans studio_slides
await prisma.$executeRawUnsafe(`
  UPDATE briefings
  SET studio_slides = slides,
      slides = '[]'::jsonb
  WHERE jsonb_typeof(slides) = 'object'
    AND slides->>'version' = '2'
    AND studio_slides IS NULL;
`);
console.log('[migration] briefings.studio_slides OK (+ migration v2 → studio_slides)');

  // ─── Nouveau système "Heures par tâche" (remplace l'ancienne analyse IA) ───
  // Colonne phase sur daily_reports (installation | dismantling, choisie en tête
  // de rapport) et sur task_templates (pilote la liste par défaut proposée).
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "daily_reports" ADD COLUMN IF NOT EXISTS "phase" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "phase" TEXT;
    `);

    // Rétro-compatibilité : les templates déjà en base sous les catégories
    // "Installation" / "Dismantling" (seed historique) n'ont pas encore de phase
    // typée — on la déduit une fois du nom de catégorie.
    await prisma.$executeRawUnsafe(`
      UPDATE "task_templates" t
      SET "phase" = 'installation'
      FROM "task_categories" c
      WHERE t."categoryId" = c."id" AND c."name" = 'Installation' AND t."phase" IS NULL;
    `);
    await prisma.$executeRawUnsafe(`
      UPDATE "task_templates" t
      SET "phase" = 'dismantling'
      FROM "task_categories" c
      WHERE t."categoryId" = c."id" AND c."name" = 'Dismantling' AND t."phase" IS NULL;
    `);

    // Table des heures/hommes saisis par tâche et par rapport journalier.
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "daily_report_task_hours" (
        "id"               TEXT             NOT NULL PRIMARY KEY,
        "report_id"        TEXT             NOT NULL,
        "task_template_id" TEXT,
        "task_title"       TEXT             NOT NULL,
        "hours"            DOUBLE PRECISION NOT NULL DEFAULT 0,
        "workers"          INTEGER          NOT NULL DEFAULT 0,
        "sort_order"       INTEGER          NOT NULL DEFAULT 0,
        "created_at"       TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "daily_report_task_hours_report_idx" ON "daily_report_task_hours" ("report_id");
    `);
    await prisma.$executeRawUnsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'daily_report_task_hours_report_id_fkey') THEN
          ALTER TABLE "daily_report_task_hours" ADD CONSTRAINT "daily_report_task_hours_report_id_fkey"
            FOREIGN KEY ("report_id") REFERENCES "daily_reports"("id") ON DELETE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'daily_report_task_hours_task_template_id_fkey') THEN
          ALTER TABLE "daily_report_task_hours" ADD CONSTRAINT "daily_report_task_hours_task_template_id_fkey"
            FOREIGN KEY ("task_template_id") REFERENCES "task_templates"("id") ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    // Ancien cache d'assignation IA (daily_entry_task_map) : plus utilisé, le
    // nouveau système saisit les heures directement, sans classification IA.
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "daily_entry_task_map";`);

    logger.info('[migration] Heures par tâche : daily_reports.phase / task_templates.phase / daily_report_task_hours OK');
  } catch (e: any) {
    logger.warn(`[migration] heures par tâche : ${e.message}`);
  }

  // ─── Colonne "sort_order" sur project_files (réordonnancement des fichiers projet) ───
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "project_files" ADD COLUMN IF NOT EXISTS "sort_order" INTEGER NOT NULL DEFAULT 0;
    `);
    logger.info('[migration] project_files.sort_order ajoutée si absente');
  } catch (e: any) {
    logger.warn(`[migration] project_files.sort_order : ${e.message}`);
  }

  // ─── Table "plan2ds" (planches 2D annotées depuis le viewer 3D — Plan 2D Studio) ───
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "plan2ds" (
        "id"         TEXT         NOT NULL,
        "project_id" TEXT         NOT NULL,
        "title"      TEXT,
        "sheets"     JSONB        NOT NULL DEFAULT '[]'::jsonb,
        "created_by" TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "plan2ds_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "plan2ds_project_id_idx" ON "plan2ds" ("project_id");
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plan2ds_project_id_fkey') THEN
          ALTER TABLE "plan2ds"
            ADD CONSTRAINT "plan2ds_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plan2ds_created_by_fkey') THEN
          ALTER TABLE "plan2ds"
            ADD CONSTRAINT "plan2ds_created_by_fkey"
            FOREIGN KEY ("created_by") REFERENCES "users"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
    logger.info('[migration] table plan2ds créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table plan2ds : ${e.message}`);
  }

  // ─── Table "plans_model_versions" (module Plans Viewbox : modèles SketchUp analysés) ───
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "plans_model_versions" (
        "id"             TEXT             NOT NULL,
        "project_id"     TEXT             NOT NULL,
        "source_file_id" TEXT,
        "file_name"      TEXT             NOT NULL,
        "source_url"     TEXT,
        "sha256"         TEXT             NOT NULL,
        "size_bytes"     INTEGER,
        "status"         TEXT             NOT NULL DEFAULT 'indexed',
        "engine_version" TEXT,
        "unit_meter"     DOUBLE PRECISION,
        "up_axis"        TEXT,
        "stats"          JSONB            NOT NULL DEFAULT '{}'::jsonb,
        "warnings"       JSONB            NOT NULL DEFAULT '[]'::jsonb,
        "scene_index"    JSONB,
        "glb_url"        TEXT,
        "glb_public_id"  TEXT,
        "glb_size"       INTEGER,
        "created_by"     TEXT,
        "created_at"     TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"     TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "plans_model_versions_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "plans_model_versions_project_id_idx" ON "plans_model_versions" ("project_id");
    `);
    await prisma.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "plans_model_versions_project_id_sha256_key" ON "plans_model_versions" ("project_id", "sha256");
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_model_versions_project_id_fkey') THEN
          ALTER TABLE "plans_model_versions"
            ADD CONSTRAINT "plans_model_versions_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_model_versions_created_by_fkey') THEN
          ALTER TABLE "plans_model_versions"
            ADD CONSTRAINT "plans_model_versions_created_by_fkey"
            FOREIGN KEY ("created_by") REFERENCES "users"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
    logger.info('[migration] table plans_model_versions créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table plans_model_versions : ${e.message}`);
  }
  // ─── Table "plans_drawing_sets" (module Plans Viewbox : jeux de plans / planches) ───
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "plans_drawing_sets" (
        "id"               TEXT         NOT NULL,
        "project_id"       TEXT         NOT NULL,
        "model_version_id" TEXT,
        "title"            TEXT         NOT NULL,
        "data"             JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "revision"         INTEGER      NOT NULL DEFAULT 0,
        "created_by"       TEXT,
        "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "plans_drawing_sets_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "plans_drawing_sets_project_id_idx" ON "plans_drawing_sets" ("project_id");
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_drawing_sets_project_id_fkey') THEN
          ALTER TABLE "plans_drawing_sets"
            ADD CONSTRAINT "plans_drawing_sets_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
    logger.info('[migration] table plans_drawing_sets créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table plans_drawing_sets : ${e.message}`);
  }
  // Colonnes ajoutées ensuite (réglages, paquet 3D en morceaux) : bloc séparé, pour qu'elles soient créées
  // même si une étape du bloc précédent (index, clés étrangères) échoue.
  for (const sql of [
    `ALTER TABLE "plans_model_versions" ADD COLUMN IF NOT EXISTS "settings" JSONB NOT NULL DEFAULT '{}'::jsonb`,
    `ALTER TABLE "plans_model_versions" ADD COLUMN IF NOT EXISTS "glb_parts" JSONB`,
    `ALTER TABLE "plans_model_versions" ADD COLUMN IF NOT EXISTS "glb_encoding" TEXT`,
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (e: any) {
      logger.warn(`[migration] plans_model_versions : ${e.message}`);
    }
  }
  // ─── Colonne "plans_access" sur users (outils Plans 2D activés personne par personne) ───
  // À la création de la colonne seulement, l'accès est donné au compte technical manager d'Amaury Pinchart ;
  // ensuite il se gère depuis l'app (Équipe › fiche du membre), ce bloc ne le réécrit plus.
  try {
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'plans_access'
        ) THEN
          ALTER TABLE "users" ADD COLUMN "plans_access" BOOLEAN NOT NULL DEFAULT false;
          UPDATE "users" SET "plans_access" = true
            WHERE "role" = 'technical_manager'
              AND ((lower("first_name") = 'amaury' AND lower("last_name") = 'pinchart')
                   OR lower("email") LIKE 'amaury.pinchart@%');
        END IF;
      END $$;
    `);
    const rows = await prisma.$queryRawUnsafe(
      `SELECT email FROM "users" WHERE "plans_access" = true ORDER BY email`
    ) as Array<{ email: string }>;
    logger.info(`[migration] accès Plans 2D : ${rows.map(r => r.email).join(', ') || 'personne'}`);
  } catch (e: any) {
    logger.warn(`[migration] users.plans_access : ${e.message}`);
  }
  // ─── Tables de la check-list de montage (handover) : bibliothèque + check-lists projet ───
  // La bibliothèque n'est pas remplie ici : bouton « Charger la bibliothèque Viewbox » (POST /checklists/templates/seed).
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "checklist_categories" (
        "id"         TEXT         NOT NULL,
        "name"       TEXT         NOT NULL,
        "phase"      TEXT         NOT NULL DEFAULT 'installation',
        "sort_order" INTEGER      NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "checklist_categories_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "checklist_template_items" (
        "id"             TEXT         NOT NULL,
        "category_id"    TEXT         NOT NULL,
        "label"          TEXT         NOT NULL,
        "hint"           TEXT,
        "scope"          TEXT         NOT NULL DEFAULT 'all',
        "photo_required" BOOLEAN      NOT NULL DEFAULT false,
        "critical"       BOOLEAN      NOT NULL DEFAULT false,
        "optional"       BOOLEAN      NOT NULL DEFAULT false,
        "active"         BOOLEAN      NOT NULL DEFAULT true,
        "sort_order"     INTEGER      NOT NULL DEFAULT 0,
        "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "checklist_template_items_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "project_checklists" (
        "id"            TEXT         NOT NULL,
        "project_id"    TEXT         NOT NULL,
        "phase"         TEXT         NOT NULL DEFAULT 'installation',
        "viewbox_type"  TEXT         NOT NULL DEFAULT 'ephemere',
        "boxes_checked" TEXT,
        "notes"         TEXT,
        "configured_by" TEXT,
        "configured_at" TIMESTAMP(3),
        "validated_by"  TEXT,
        "validated_at"  TIMESTAMP(3),
        "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "project_checklists_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "project_checklist_items" (
        "id"               TEXT         NOT NULL,
        "checklist_id"     TEXT         NOT NULL,
        "template_item_id" TEXT,
        "category_name"    TEXT         NOT NULL,
        "label"            TEXT         NOT NULL,
        "hint"             TEXT,
        "photo_required"   BOOLEAN      NOT NULL DEFAULT false,
        "critical"         BOOLEAN      NOT NULL DEFAULT false,
        "sort_order"       INTEGER      NOT NULL DEFAULT 0,
        "status"           TEXT         NOT NULL DEFAULT 'pending',
        "comment"          TEXT,
        "checked_by"       TEXT,
        "checked_at"       TIMESTAMP(3),
        "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "project_checklist_items_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "project_checklist_photos" (
        "id"          TEXT         NOT NULL,
        "item_id"     TEXT         NOT NULL,
        "photo_url"   TEXT         NOT NULL,
        "public_id"   TEXT,
        "uploaded_by" TEXT,
        "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "project_checklist_photos_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "project_checklist_logs" (
        "id"          TEXT         NOT NULL,
        "item_id"     TEXT         NOT NULL,
        "from_status" TEXT,
        "to_status"   TEXT         NOT NULL,
        "comment"     TEXT,
        "user_id"     TEXT,
        "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "project_checklist_logs_pkey" PRIMARY KEY ("id")
      );
    `);
    for (const sql of [
      `CREATE INDEX IF NOT EXISTS "checklist_template_items_category_id_idx" ON "checklist_template_items" ("category_id")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "project_checklists_project_id_phase_key" ON "project_checklists" ("project_id", "phase")`,
      `CREATE INDEX IF NOT EXISTS "project_checklist_items_checklist_id_idx" ON "project_checklist_items" ("checklist_id")`,
      `CREATE INDEX IF NOT EXISTS "project_checklist_photos_item_id_idx" ON "project_checklist_photos" ("item_id")`,
      `CREATE INDEX IF NOT EXISTS "project_checklist_logs_item_id_idx" ON "project_checklist_logs" ("item_id")`,
    ]) {
      await prisma.$executeRawUnsafe(sql);
    }
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checklist_template_items_category_id_fkey') THEN
          ALTER TABLE "checklist_template_items"
            ADD CONSTRAINT "checklist_template_items_category_id_fkey"
            FOREIGN KEY ("category_id") REFERENCES "checklist_categories"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_checklists_project_id_fkey') THEN
          ALTER TABLE "project_checklists"
            ADD CONSTRAINT "project_checklists_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_checklist_items_checklist_id_fkey') THEN
          ALTER TABLE "project_checklist_items"
            ADD CONSTRAINT "project_checklist_items_checklist_id_fkey"
            FOREIGN KEY ("checklist_id") REFERENCES "project_checklists"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_checklist_photos_item_id_fkey') THEN
          ALTER TABLE "project_checklist_photos"
            ADD CONSTRAINT "project_checklist_photos_item_id_fkey"
            FOREIGN KEY ("item_id") REFERENCES "project_checklist_items"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_checklist_logs_item_id_fkey') THEN
          ALTER TABLE "project_checklist_logs"
            ADD CONSTRAINT "project_checklist_logs_item_id_fkey"
            FOREIGN KEY ("item_id") REFERENCES "project_checklist_items"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
    logger.info('[migration] tables de la check-list de montage créées si absentes');
  } catch (e: any) {
    logger.warn(`[migration] check-list de montage : ${e.message}`);
  }
  // ─── Check-list : documents joints (en plus des photos) ───
  for (const sql of [
    `ALTER TABLE "project_checklist_photos" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'photo'`,
    `ALTER TABLE "project_checklist_photos" ADD COLUMN IF NOT EXISTS "file_name" TEXT`,
    `ALTER TABLE "project_checklist_photos" ADD COLUMN IF NOT EXISTS "mime_type" TEXT`,
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (e: any) {
      logger.warn(`[migration] project_checklist_photos : ${e.message}`);
    }
  }
  // ─── Check-list : la catégorie « Préparation et réception du site » passe dans la phase « preparation »
  // (onglet Infos du projet, plus dans le handover). Une seule fois (repère checklists.preparationSplit dans
  // app_settings) : dans la bibliothèque, et dans les check-lists installation déjà configurées, dont les
  // points (statuts, photos, historique) sont déplacés dans une check-list « preparation » du même projet.
  try {
    await prisma.$executeRawUnsafe(`
      DO $$
      DECLARE
        r RECORD;
        prep_id TEXT;
      BEGIN
        IF EXISTS (SELECT 1 FROM "app_settings" WHERE "key" = 'checklists.preparationSplit') THEN
          RETURN;
        END IF;
        UPDATE "checklist_categories" SET "phase" = 'preparation'
          WHERE "phase" = 'installation' AND "name" = 'Préparation et réception du site';
        FOR r IN
          SELECT DISTINCT c."id", c."project_id", c."viewbox_type", c."configured_by", c."configured_at", c."validated_by", c."validated_at"
          FROM "project_checklists" c
          JOIN "project_checklist_items" i ON i."checklist_id" = c."id"
          WHERE c."phase" = 'installation' AND i."category_name" = 'Préparation et réception du site'
        LOOP
          SELECT "id" INTO prep_id FROM "project_checklists" WHERE "project_id" = r."project_id" AND "phase" = 'preparation';
          IF prep_id IS NULL THEN
            prep_id := md5(random()::text || clock_timestamp()::text || r."id")::uuid::text;
            INSERT INTO "project_checklists" ("id", "project_id", "phase", "viewbox_type", "configured_by", "configured_at", "validated_by", "validated_at", "created_at", "updated_at")
            VALUES (prep_id, r."project_id", 'preparation', r."viewbox_type", r."configured_by", r."configured_at", r."validated_by", r."validated_at", now(), now());
          END IF;
          UPDATE "project_checklist_items" SET "checklist_id" = prep_id, "updated_at" = now()
            WHERE "checklist_id" = r."id" AND "category_name" = 'Préparation et réception du site';
        END LOOP;
        INSERT INTO "app_settings" ("key", "value", "updated_at") VALUES ('checklists.preparationSplit', 'true'::jsonb, now());
      END $$;
    `);
    logger.info('[migration] check-list : phase préparation séparée de l’installation (si pas déjà fait)');
  } catch (e: any) {
    logger.warn(`[migration] check-list préparation : ${e.message}`);
  }

  // ─── Plans Viewbox › Étude structure : bibliothèque partagée et études ───
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "struct_library_items" (
        "id"              TEXT         NOT NULL,
        "kind"            TEXT         NOT NULL,
        "key"             TEXT         NOT NULL,
        "name"            TEXT         NOT NULL,
        "data"            JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "source"          TEXT,
        "key_struct_ref"  TEXT,
        "key_article"     TEXT,
        "key_definition"  TEXT,
        "key_fingerprint" TEXT,
        "key_module_type" TEXT,
        "disabled"        BOOLEAN      NOT NULL DEFAULT false,
        "confirmed_by"    TEXT,
        "confirmed_at"    TIMESTAMP(3),
        "history"         JSONB        NOT NULL DEFAULT '[]'::jsonb,
        "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "struct_library_items_pkey" PRIMARY KEY ("id")
      );
    `);
    for (const sql of [
      `CREATE UNIQUE INDEX IF NOT EXISTS "struct_library_items_kind_key_key" ON "struct_library_items" ("kind", "key")`,
      `CREATE INDEX IF NOT EXISTS "struct_library_items_key_struct_ref_idx" ON "struct_library_items" ("key_struct_ref")`,
      `CREATE INDEX IF NOT EXISTS "struct_library_items_key_article_idx" ON "struct_library_items" ("key_article")`,
      `CREATE INDEX IF NOT EXISTS "struct_library_items_key_definition_idx" ON "struct_library_items" ("key_definition")`,
      `CREATE INDEX IF NOT EXISTS "struct_library_items_key_fingerprint_idx" ON "struct_library_items" ("key_fingerprint")`,
      `CREATE INDEX IF NOT EXISTS "struct_library_items_key_module_type_idx" ON "struct_library_items" ("key_module_type")`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] table struct_library_items créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table struct_library_items : ${e.message}`);
  }
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "struct_studies" (
        "id"               TEXT         NOT NULL,
        "project_id"       TEXT         NOT NULL,
        "model_version_id" TEXT,
        "name"             TEXT         NOT NULL DEFAULT 'Étude structure',
        "settings"         JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "assignments"      JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "results_summary"  JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "status"           TEXT         NOT NULL DEFAULT 'draft',
        "stale"            BOOLEAN      NOT NULL DEFAULT false,
        "created_by"       TEXT,
        "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "struct_studies_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "struct_studies_project_id_idx" ON "struct_studies" ("project_id")`);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'struct_studies_project_id_fkey') THEN
          ALTER TABLE "struct_studies"
            ADD CONSTRAINT "struct_studies_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
    logger.info('[migration] table struct_studies créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table struct_studies : ${e.message}`);
  }
  // rapports PDF enregistrés d'une étude (fichier sur Cloudinary)
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "struct_reports" (
        "id"             TEXT         NOT NULL,
        "study_id"       TEXT         NOT NULL,
        "lang"           TEXT         NOT NULL DEFAULT 'fr',
        "variant"        TEXT         NOT NULL DEFAULT 'compact',
        "verdict"        TEXT,
        "pages"          INTEGER,
        "file_name"      TEXT         NOT NULL,
        "cloudinary_url" TEXT         NOT NULL,
        "public_id"      TEXT,
        "size_bytes"     INTEGER,
        "created_by"     TEXT,
        "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "struct_reports_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "struct_reports_study_id_idx" ON "struct_reports" ("study_id")`);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'struct_reports_study_id_fkey') THEN
          ALTER TABLE "struct_reports"
            ADD CONSTRAINT "struct_reports_study_id_fkey"
            FOREIGN KEY ("study_id") REFERENCES "struct_studies"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
    logger.info('[migration] table struct_reports créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table struct_reports : ${e.message}`);
  }
  // journal des appels à l'IA de l'étude structure (jetons, coût estimé, durée)
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "struct_ai_calls" (
        "id"            TEXT             NOT NULL,
        "kind"          TEXT             NOT NULL,
        "model"         TEXT             NOT NULL,
        "input_tokens"  INTEGER          NOT NULL DEFAULT 0,
        "output_tokens" INTEGER          NOT NULL DEFAULT 0,
        "cost_usd"      DOUBLE PRECISION,
        "duration_ms"   INTEGER          NOT NULL DEFAULT 0,
        "ok"            BOOLEAN          NOT NULL DEFAULT true,
        "error"         TEXT,
        "user_id"       TEXT,
        "study_id"      TEXT,
        "created_at"    TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "struct_ai_calls_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "struct_ai_calls_created_at_idx" ON "struct_ai_calls" ("created_at")`);
    logger.info('[migration] table struct_ai_calls créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table struct_ai_calls : ${e.message}`);
  }
  // conversation avec le conseil ingénieur IA d'une étude structure (messages de l'API Claude, résultats d'outils)
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "struct_advisor_threads" (
        "study_id"   TEXT         NOT NULL,
        "messages"   JSONB        NOT NULL DEFAULT '[]',
        "variants"   JSONB        NOT NULL DEFAULT '[]',
        "updated_by" TEXT,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "struct_advisor_threads_pkey" PRIMARY KEY ("study_id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'struct_advisor_threads_study_id_fkey') THEN
          ALTER TABLE "struct_advisor_threads"
            ADD CONSTRAINT "struct_advisor_threads_study_id_fkey"
            FOREIGN KEY ("study_id") REFERENCES "struct_studies"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
    logger.info('[migration] table struct_advisor_threads créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] table struct_advisor_threads : ${e.message}`);
  }

  // ─── Loading liste (module Plans Viewbox) : règles validées + historique, catalogue ajouté, mémoire des produits,
  // listes par version de modèle, observations (prédit vs final), bancs d'étalonnage
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "loading_rules" (
        "id"         TEXT         NOT NULL,
        "key"        TEXT         NOT NULL,
        "kind"       TEXT         NOT NULL,
        "article"    TEXT         NOT NULL,
        "data"       JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "confidence" TEXT         NOT NULL,
        "source"     TEXT         NOT NULL,
        "active"     BOOLEAN      NOT NULL DEFAULT true,
        "version"    INTEGER      NOT NULL DEFAULT 1,
        "updated_by" TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "loading_rules_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "loading_rules_key_key" ON "loading_rules" ("key")`,
      `CREATE INDEX IF NOT EXISTS "loading_rules_article_idx" ON "loading_rules" ("article")`,
      `CREATE TABLE IF NOT EXISTS "loading_rule_history" (
        "id"         TEXT         NOT NULL,
        "rule_key"   TEXT         NOT NULL,
        "version"    INTEGER      NOT NULL,
        "before"     JSONB,
        "after"      JSONB,
        "reason"     TEXT,
        "source"     TEXT         NOT NULL,
        "project_id" TEXT,
        "list_id"    TEXT,
        "user_id"    TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "loading_rule_history_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "loading_rule_history_rule_key_version_idx" ON "loading_rule_history" ("rule_key", "version")`,
      `CREATE TABLE IF NOT EXISTS "loading_catalogue_items" (
        "ref"         TEXT         NOT NULL,
        "designation" TEXT         NOT NULL,
        "data"        JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "created_by"  TEXT,
        "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "loading_catalogue_items_pkey" PRIMARY KEY ("ref")
      )`,
      `CREATE TABLE IF NOT EXISTS "loading_product_matches" (
        "id"              TEXT         NOT NULL,
        "signature"       TEXT         NOT NULL,
        "key_definition"  TEXT,
        "key_fingerprint" TEXT,
        "article"         TEXT         NOT NULL,
        "triangles"       INTEGER,
        "user_id"         TEXT,
        "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "loading_product_matches_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "loading_product_matches_signature_key" ON "loading_product_matches" ("signature")`,
      `CREATE INDEX IF NOT EXISTS "loading_product_matches_key_fingerprint_idx" ON "loading_product_matches" ("key_fingerprint")`,
      `CREATE TABLE IF NOT EXISTS "loading_lists" (
        "id"               TEXT         NOT NULL,
        "project_id"       TEXT         NOT NULL,
        "model_version_id" TEXT,
        "topology"         JSONB,
        "overrides"        JSONB,
        "answers"          JSONB,
        "lines"            JSONB,
        "corrections"      JSONB,
        "status"           TEXT         NOT NULL DEFAULT 'brouillon',
        "rules_version"    TEXT,
        "input_key"        TEXT,
        "order_no"         TEXT,
        "revision"         INTEGER      NOT NULL DEFAULT 1,
        "validated_by"     TEXT,
        "validated_at"     TIMESTAMP(3),
        "created_by"       TEXT,
        "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "loading_lists_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "loading_lists_project_id_idx" ON "loading_lists" ("project_id")`,
      `DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loading_lists_project_id_fkey') THEN
          ALTER TABLE "loading_lists"
            ADD CONSTRAINT "loading_lists_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
      `CREATE TABLE IF NOT EXISTS "loading_observations" (
        "id"         TEXT             NOT NULL,
        "list_id"    TEXT,
        "bench_id"   TEXT,
        "article"    TEXT             NOT NULL,
        "rule_keys"  JSONB,
        "predicted"  DOUBLE PRECISION,
        "final"      DOUBLE PRECISION,
        "kind"       TEXT             NOT NULL,
        "note"       TEXT,
        "user_id"    TEXT,
        "created_at" TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "loading_observations_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "loading_observations_article_idx" ON "loading_observations" ("article")`,
      `CREATE INDEX IF NOT EXISTS "loading_observations_list_id_idx" ON "loading_observations" ("list_id")`,
      `DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loading_observations_list_id_fkey') THEN
          ALTER TABLE "loading_observations"
            ADD CONSTRAINT "loading_observations_list_id_fkey"
            FOREIGN KEY ("list_id") REFERENCES "loading_lists"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
      `CREATE TABLE IF NOT EXISTS "loading_benches" (
        "id"               TEXT         NOT NULL,
        "name"             TEXT         NOT NULL,
        "project_id"       TEXT,
        "model_version_id" TEXT,
        "topology"         JSONB        NOT NULL,
        "answers"          JSONB        NOT NULL,
        "real_lines"       JSONB        NOT NULL,
        "judgements"       JSONB,
        "column_map"       JSONB,
        "created_by"       TEXT,
        "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "loading_benches_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "loading_benches_name_key" ON "loading_benches" ("name")`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] tables loading_* créées si absentes');
  } catch (e: any) {
    logger.warn(`[migration] tables loading_* : ${e.message}`);
  }

  // ─── Pièces jointes des daily reports (fichiers + état des check-lists, intégrés dans le PDF) ───
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "daily_report_attachments" (
        "id"              TEXT         NOT NULL,
        "report_id"       TEXT         NOT NULL,
        "kind"            TEXT         NOT NULL DEFAULT 'file',
        "file_url"        TEXT,
        "public_id"       TEXT,
        "resource_type"   TEXT,
        "file_name"       TEXT         NOT NULL,
        "mime_type"       TEXT,
        "size_bytes"      INTEGER,
        "page_count"      INTEGER,
        "embeddable"      BOOLEAN      NOT NULL DEFAULT true,
        "checklist_phase" TEXT,
        "snapshot"        JSONB,
        "snapshot_at"     TIMESTAMP(3),
        "sort_order"      INTEGER      NOT NULL DEFAULT 0,
        "created_by"      TEXT,
        "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "daily_report_attachments_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "daily_report_attachments_report_id_idx" ON "daily_report_attachments" ("report_id")`,
      `DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'daily_report_attachments_report_id_fkey') THEN
          ALTER TABLE "daily_report_attachments"
            ADD CONSTRAINT "daily_report_attachments_report_id_fkey"
            FOREIGN KEY ("report_id") REFERENCES "daily_reports"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] table daily_report_attachments créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] daily_report_attachments : ${e.message}`);
  }

  // Vues 2D partagées entre appareils (Plans Viewbox) : un téléphone télécharge une vue calculée sur un ordinateur
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "plans_linework_cache" (
        "key"        TEXT         NOT NULL,
        "model_key"  TEXT         NOT NULL,
        "data"       BYTEA        NOT NULL,
        "size"       INTEGER      NOT NULL,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "used_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "plans_linework_cache_pkey" PRIMARY KEY ("key")
      )`,
      `CREATE INDEX IF NOT EXISTS "plans_linework_cache_model_key_idx" ON "plans_linework_cache" ("model_key")`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] table plans_linework_cache créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] plans_linework_cache : ${e.message}`);
  }
  // ─── Droits donnés personne par personne (users.access_grants) ───
  // Un installateur / ouvrier ne fait que consulter ses projets ; un responsable peut lui donner le droit de remplir
  // les daily reports, le handover ou les check-lists (Équipe › fiche du membre). Voir src/middleware/access.ts.
  try {
    await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "access_grants" TEXT[] NOT NULL DEFAULT '{}'`);
    logger.info('[migration] colonne users.access_grants créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] users.access_grants : ${e.message}`);
  }

  // ─── Liens « mot de passe oublié » (src/routes/auth.ts) ───
  try {
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
      "id"         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      "user_id"    TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "token"      TEXT NOT NULL UNIQUE,
      "expires_at" TIMESTAMP NOT NULL,
      "used"       BOOLEAN DEFAULT FALSE,
      "created_at" TIMESTAMP DEFAULT NOW()
    )`);
    logger.info('[migration] table password_reset_tokens créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] password_reset_tokens : ${e.message}`);
  }

  // ─── Demandes d'infos par mail (src/services/infoRequestService.ts) ───
  // Une demande par destinataire et par envoi (réf. INFO-XXXXXX dans le sujet), ses questions dans info_request_items.
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "info_requests" (
        "id"                TEXT         NOT NULL,
        "project_id"        TEXT         NOT NULL,
        "ref"               TEXT         NOT NULL,
        "web_token"         TEXT         NOT NULL,
        "recipient_user_id" TEXT,
        "recipient_email"   TEXT         NOT NULL,
        "recipient_name"    TEXT,
        "lang"              TEXT         NOT NULL DEFAULT 'fr',
        "message"           TEXT,
        "status"            TEXT         NOT NULL DEFAULT 'open',
        "plan"              JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "next_reminder_at"  TIMESTAMP(3),
        "reminders_sent"    INTEGER      NOT NULL DEFAULT 0,
        "last_sent_at"      TIMESTAMP(3),
        "last_reply_at"     TIMESTAMP(3),
        "history"           JSONB        NOT NULL DEFAULT '[]'::jsonb,
        "created_by"        TEXT,
        "created_at"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "info_requests_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "info_requests_ref_key" ON "info_requests" ("ref")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "info_requests_web_token_key" ON "info_requests" ("web_token")`,
      `CREATE INDEX IF NOT EXISTS "info_requests_project_id_idx" ON "info_requests" ("project_id")`,
      `CREATE INDEX IF NOT EXISTS "info_requests_status_next_reminder_at_idx" ON "info_requests" ("status", "next_reminder_at")`,
      `DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'info_requests_project_id_fkey') THEN
          ALTER TABLE "info_requests"
            ADD CONSTRAINT "info_requests_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
      `CREATE TABLE IF NOT EXISTS "info_request_items" (
        "id"           TEXT         NOT NULL,
        "request_id"   TEXT         NOT NULL,
        "number"       INTEGER      NOT NULL,
        "field"        TEXT         NOT NULL,
        "label"        TEXT         NOT NULL,
        "question"     TEXT,
        "kind"         TEXT         NOT NULL,
        "needed_by"    TIMESTAMP(3),
        "status"       TEXT         NOT NULL DEFAULT 'pending',
        "before"       TEXT,
        "answer_raw"   TEXT,
        "answer_value" TEXT,
        "answered_at"  TIMESTAMP(3),
        "source"       TEXT,
        "note"         TEXT,
        "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "info_request_items_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "info_request_items_request_id_idx" ON "info_request_items" ("request_id")`,
      `DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'info_request_items_request_id_fkey') THEN
          ALTER TABLE "info_request_items"
            ADD CONSTRAINT "info_request_items_request_id_fkey"
            FOREIGN KEY ("request_id") REFERENCES "info_requests"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] tables info_requests / info_request_items créées si absentes');
  } catch (e: any) {
    logger.warn(`[migration] info_requests : ${e.message}`);
  }
  // Planning estimatif de montage (onglet Infos, js/19-assembly-plan.js) : un par projet et par phase
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "assembly_plans" (
        "id"              TEXT NOT NULL,
        "project_id"      TEXT NOT NULL,
        "phase"           TEXT NOT NULL,
        "data"            JSONB NOT NULL DEFAULT '{}',
        "revision"        INTEGER NOT NULL DEFAULT 0,
        "updated_by"      TEXT,
        "updated_by_name" TEXT,
        "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "assembly_plans_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "assembly_plans_project_id_phase_key" ON "assembly_plans" ("project_id", "phase")`,
      `DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assembly_plans_project_id_fkey') THEN
          ALTER TABLE "assembly_plans"
            ADD CONSTRAINT "assembly_plans_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] table assembly_plans créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] assembly_plans : ${e.message}`);
  }

  // Fichiers de plus de 10 Mo (limite de l'offre Cloudinary) rangés en morceaux, recollés par /api/v1/public/files
  try {
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "split_files" (
      "id"         TEXT         NOT NULL,
      "file_name"  TEXT         NOT NULL,
      "mime_type"  TEXT         NOT NULL,
      "size"       INTEGER      NOT NULL,
      "parts"      JSONB        NOT NULL,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "split_files_pkey" PRIMARY KEY ("id")
    )`);
    logger.info('[migration] table split_files créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] split_files : ${e.message}`);
  }
  // Handover : check-list de montage seulement en annexe (A. Pinchart 16.11.2026)
  try {
    await prisma.$executeRawUnsafe('ALTER TABLE "handovers" ADD COLUMN IF NOT EXISTS "checklist_annex" BOOLEAN NOT NULL DEFAULT false');
  } catch (e: any) {
    logger.warn(`[migration] handovers.checklist_annex : ${e.message}`);
  }
  // Handover : place de la check-list body | annex | none (A. Pinchart 18.11.2026 : « il y a toujours la checklist même si je décoche »)
  try {
    await prisma.$executeRawUnsafe(`ALTER TABLE "handovers" ADD COLUMN IF NOT EXISTS "checklist_mode" TEXT NOT NULL DEFAULT 'body'`);
    // handovers mis « en annexe » avant cette colonne (checklist_annex est tenu à jour à chaque écriture, donc rejouable)
    await prisma.$executeRawUnsafe(`UPDATE "handovers" SET "checklist_mode" = 'annex' WHERE "checklist_annex" = true AND "checklist_mode" = 'body'`);
  } catch (e: any) {
    logger.warn(`[migration] handovers.checklist_mode : ${e.message}`);
  }
  // Handover : langue du lien de signature client (A. Pinchart 16.11.2026)
  try {
    await prisma.$executeRawUnsafe(`ALTER TABLE "handovers" ADD COLUMN IF NOT EXISTS "signature_lang" TEXT NOT NULL DEFAULT 'fr'`);
  } catch (e: any) {
    logger.warn(`[migration] handovers.signature_lang : ${e.message}`);
  }
  // Handover : attestation de bon montage (annexe V, arrêté du 25.07.2022) jointe au PDF signé (A. Pinchart 26.11.2026)
  try {
    await prisma.$executeRawUnsafe(`ALTER TABLE "handovers" ADD COLUMN IF NOT EXISTS "attestation" JSONB`);
  } catch (e: any) {
    logger.warn(`[migration] handovers.attestation : ${e.message}`);
  }
  // Validation des plans par le client : demandes + journal (A. Pinchart 17.11.2026)
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "plan_approvals" (
        "id"                TEXT         NOT NULL,
        "project_id"        TEXT         NOT NULL,
        "ref"               TEXT         NOT NULL,
        "token"             TEXT         NOT NULL,
        "revision"          TEXT         NOT NULL,
        "status"            TEXT         NOT NULL DEFAULT 'pending',
        "lang"              TEXT         NOT NULL DEFAULT 'fr',
        "message"           TEXT,
        "source_file_id"    TEXT,
        "file_name"         TEXT         NOT NULL,
        "file_url"          TEXT         NOT NULL,
        "file_public_id"    TEXT,
        "file_size"         INTEGER      NOT NULL,
        "file_sha256"       TEXT         NOT NULL,
        "page_count"        INTEGER      NOT NULL,
        "signer_name"       TEXT         NOT NULL,
        "signer_email"      TEXT         NOT NULL,
        "cc_emails"         JSONB        NOT NULL DEFAULT '[]',
        "expires_at"        TIMESTAMP(3) NOT NULL,
        "code_hash"         TEXT,
        "code_expires_at"   TIMESTAMP(3),
        "code_attempts"     INTEGER      NOT NULL DEFAULT 0,
        "codes_sent"        INTEGER      NOT NULL DEFAULT 0,
        "last_code_at"      TIMESTAMP(3),
        "decided_at"        TIMESTAMP(3),
        "signed_name"       TEXT,
        "signed_title"      TEXT,
        "signed_company"    TEXT,
        "comment"           TEXT,
        "signature_image"   TEXT,
        "signed_ip"         TEXT,
        "signed_user_agent" TEXT,
        "signed_file_url"   TEXT,
        "signed_file_id"    TEXT,
        "signed_sha256"     TEXT,
        "created_by"        TEXT,
        "created_at"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "plan_approvals_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "plan_approvals_ref_key" ON "plan_approvals" ("ref")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "plan_approvals_token_key" ON "plan_approvals" ("token")`,
      `CREATE INDEX IF NOT EXISTS "plan_approvals_project_id_idx" ON "plan_approvals" ("project_id")`,
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plan_approvals_project_id_fkey') THEN
          ALTER TABLE "plan_approvals"
            ADD CONSTRAINT "plan_approvals_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
      `CREATE TABLE IF NOT EXISTS "plan_approval_events" (
        "id"          TEXT         NOT NULL,
        "approval_id" TEXT         NOT NULL,
        "kind"        TEXT         NOT NULL,
        "at"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "ip"          TEXT,
        "user_agent"  TEXT,
        "by_user_id"  TEXT,
        "detail"      TEXT,
        CONSTRAINT "plan_approval_events_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "plan_approval_events_approval_id_at_idx" ON "plan_approval_events" ("approval_id", "at")`,
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plan_approval_events_approval_id_fkey') THEN
          ALTER TABLE "plan_approval_events"
            ADD CONSTRAINT "plan_approval_events_approval_id_fkey"
            FOREIGN KEY ("approval_id") REFERENCES "plan_approvals"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] tables plan_approvals / plan_approval_events créées si absentes');
  } catch (e: any) {
    logger.warn(`[migration] plan_approvals : ${e.message}`);
  }
  await migrateBriefingNext();
  await migrateThermal();
  await migrateProjectReview();
}

/**
 * État du projet, suivi du chantier, analyse opérationnelle IA (A. Pinchart 01.12.2026). Additif, rejouable :
 * colonnes nulles par défaut (projets et fiches existants inchangés), deux tables, index partiel « une analyse en cours par projet ».
 * Au démarrage, une analyse restée « running » (serveur redémarré pendant l'appel) passe en « failed ».
 */
export async function migrateProjectReview() {
  try {
    for (const sql of [
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "closure" JSONB`,
      `ALTER TABLE "handovers" ADD COLUMN IF NOT EXISTS "kind" TEXT`,
      `CREATE TABLE IF NOT EXISTS "project_followups" (
        "id"            TEXT         NOT NULL,
        "project_id"    TEXT         NOT NULL,
        "kind"          TEXT         NOT NULL,
        "title"         TEXT         NOT NULL,
        "description"   TEXT,
        "phase"         TEXT,
        "status"        TEXT         NOT NULL DEFAULT 'open',
        "planned_at"    TIMESTAMP(3),
        "actual_at"     TIMESTAMP(3),
        "reason"        TEXT,
        "owner_name"    TEXT,
        "owner_user_id" TEXT,
        "due_date"      TIMESTAMP(3),
        "proof_note"    TEXT,
        "proof_url"     TEXT,
        "proof_file_id" TEXT,
        "source_type"   TEXT,
        "source_id"     TEXT,
        "origin"        TEXT         NOT NULL DEFAULT 'manual',
        "origin_key"    TEXT,
        "details"       JSONB,
        "priority"      TEXT,
        "created_by"    TEXT,
        "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "closed_at"     TIMESTAMP(3),
        "closed_by"     TEXT,
        CONSTRAINT "project_followups_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "project_followups_project_id_idx" ON "project_followups" ("project_id")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "project_followups_origin_key_key" ON "project_followups" ("origin_key")`,
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_followups_project_id_fkey') THEN
          ALTER TABLE "project_followups" ADD CONSTRAINT "project_followups_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
      `CREATE TABLE IF NOT EXISTS "project_analyses" (
        "id"                TEXT         NOT NULL,
        "project_id"        TEXT         NOT NULL,
        "status"            TEXT         NOT NULL DEFAULT 'running',
        "requested_by"      TEXT,
        "requested_by_name" TEXT,
        "prompt_version"    TEXT         NOT NULL,
        "schema_version"    TEXT         NOT NULL,
        "model"             TEXT,
        "source_hash"       TEXT,
        "snapshot"          JSONB,
        "result"            JSONB,
        "warnings"          JSONB,
        "error"             TEXT,
        "usage"             JSONB,
        "duration_ms"       INTEGER,
        "validated_by"      TEXT,
        "validated_by_name" TEXT,
        "validated_at"      TIMESTAMP(3),
        "validation_note"   TEXT,
        "created_at"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "finished_at"       TIMESTAMP(3),
        CONSTRAINT "project_analyses_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "project_analyses_project_id_idx" ON "project_analyses" ("project_id")`,
      // une seule analyse en cours par projet : le 2e lancement (double clic, 2 onglets) échoue sur cet index
      `CREATE UNIQUE INDEX IF NOT EXISTS "project_analyses_one_running" ON "project_analyses" ("project_id") WHERE "status" = 'running'`,
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_analyses_project_id_fkey') THEN
          ALTER TABLE "project_analyses" ADD CONSTRAINT "project_analyses_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
      `UPDATE "project_analyses" SET "status" = 'failed', "error" = 'Serveur redémarré pendant l''analyse : relancer.', "finished_at" = CURRENT_TIMESTAMP WHERE "status" = 'running'`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] état du projet / suivi / analyses : colonnes et tables créées si absentes');
  } catch (e: any) {
    logger.warn(`[migration] project review : ${e.message}`);
  }
}

/** Plans Viewbox › Étude thermique : bibliothèque partagée (matériaux, produits, parois types, détails). Additif, rejouable. */
export async function migrateThermal() {
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "thermal_library_items" (
        "id"           TEXT         NOT NULL,
        "kind"         TEXT         NOT NULL,
        "key"          TEXT         NOT NULL,
        "name"         TEXT         NOT NULL,
        "data"         JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "status"       TEXT         NOT NULL DEFAULT 'suggested',
        "disabled"     BOOLEAN      NOT NULL DEFAULT false,
        "confirmed_by" TEXT,
        "confirmed_at" TIMESTAMP(3),
        "history"      JSONB        NOT NULL DEFAULT '[]'::jsonb,
        "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "thermal_library_items_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "thermal_library_items_kind_key_key" ON "thermal_library_items" ("kind", "key")`);
    logger.info('[migration] table thermal_library_items créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] thermal_library_items : ${e.message}`);
  }
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "thermal_studies" (
        "id"               TEXT         NOT NULL,
        "project_id"       TEXT         NOT NULL,
        "model_version_id" TEXT,
        "name"             TEXT         NOT NULL DEFAULT 'Étude thermique',
        "settings"         JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "results_summary"  JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "status"           TEXT         NOT NULL DEFAULT 'draft',
        "created_by"       TEXT,
        "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "thermal_studies_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "thermal_studies_project_id_idx" ON "thermal_studies" ("project_id")`,
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'thermal_studies_project_id_fkey') THEN
          ALTER TABLE "thermal_studies"
            ADD CONSTRAINT "thermal_studies_project_id_fkey"
            FOREIGN KEY ("project_id") REFERENCES "projects"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] table thermal_studies créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] thermal_studies : ${e.message}`);
  }
  try {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS "thermal_reports" (
        "id"              TEXT         NOT NULL,
        "study_id"        TEXT         NOT NULL,
        "project_id"      TEXT         NOT NULL,
        "kind"            TEXT         NOT NULL DEFAULT 'pdf',
        "lang"            TEXT         NOT NULL DEFAULT 'fr',
        "variant"         TEXT         NOT NULL DEFAULT 'compact',
        "verdict"         TEXT,
        "pages"           INTEGER,
        "file_name"       TEXT         NOT NULL,
        "url"             TEXT         NOT NULL,
        "public_id"       TEXT,
        "size_bytes"      INTEGER,
        "project_file_id" TEXT,
        "created_by"      TEXT,
        "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "thermal_reports_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "thermal_reports_study_id_idx" ON "thermal_reports" ("study_id")`,
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'thermal_reports_study_id_fkey') THEN
          ALTER TABLE "thermal_reports"
            ADD CONSTRAINT "thermal_reports_study_id_fkey"
            FOREIGN KEY ("study_id") REFERENCES "thermal_studies"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    ])
      await prisma.$executeRawUnsafe(sql);
    logger.info('[migration] table thermal_reports créée si absente');
  } catch (e: any) {
    logger.warn(`[migration] thermal_reports : ${e.message}`);
  }
}

/** VEM Chantier (application des installateurs) : colonnes et tables, toutes additives et rejouables. */
export async function migrateChantier() {
  const steps = [
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pin_hash" TEXT`,
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pin_failed" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pin_locked_until" TIMESTAMP(3)`,
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lang" TEXT`,
    `ALTER TABLE "project_team" ADD COLUMN IF NOT EXISTS "crew_lead" BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE "project_team" ADD COLUMN IF NOT EXISTS "access_until" TIMESTAMP(3)`,
    `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "site_days_before" INTEGER`,
    `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "site_days_after" INTEGER`,
    `ALTER TABLE "project_files" ADD COLUMN IF NOT EXISTS "site_section" TEXT`,
    `ALTER TABLE "daily_report_task_hours" ADD COLUMN IF NOT EXISTS "quantities" JSONB`,
    `ALTER TABLE "daily_report_task_hours" ADD COLUMN IF NOT EXISTS "source_timesheet_id" TEXT`,
    `ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "quantity_fields" JSONB`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "source" TEXT`,
    `CREATE TABLE IF NOT EXISTS "chantier_invites" (
      "id"         TEXT         NOT NULL,
      "token"      TEXT         NOT NULL,
      "user_id"    TEXT         NOT NULL,
      "created_by" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expires_at" TIMESTAMP(3) NOT NULL,
      "used_at"    TIMESTAMP(3),
      CONSTRAINT "chantier_invites_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "chantier_invites_token_key" ON "chantier_invites" ("token")`,
    `CREATE INDEX IF NOT EXISTS "chantier_invites_user_id_idx" ON "chantier_invites" ("user_id")`,
    `CREATE TABLE IF NOT EXISTS "site_timesheets" (
      "id"              TEXT         NOT NULL,
      "project_id"      TEXT         NOT NULL,
      "work_date"       TEXT         NOT NULL,
      "filled_by"       TEXT         NOT NULL,
      "filled_role"     TEXT         NOT NULL,
      "status"          TEXT         NOT NULL DEFAULT 'draft',
      "present"         JSONB        NOT NULL DEFAULT '[]',
      "lines"           JSONB        NOT NULL DEFAULT '[]',
      "comment"         TEXT,
      "submitted_at"    TIMESTAMP(3),
      "validated_by"    TEXT,
      "validated_at"    TIMESTAMP(3),
      "return_comment"  TEXT,
      "daily_report_id" TEXT,
      "history"         JSONB        NOT NULL DEFAULT '[]',
      "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "site_timesheets_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "site_timesheets_project_id_work_date_filled_by_key" ON "site_timesheets" ("project_id", "work_date", "filled_by")`,
    `CREATE INDEX IF NOT EXISTS "site_timesheets_project_id_idx" ON "site_timesheets" ("project_id")`,
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'site_timesheets_project_id_fkey') THEN
        ALTER TABLE "site_timesheets"
          ADD CONSTRAINT "site_timesheets_project_id_fkey"
          FOREIGN KEY ("project_id") REFERENCES "projects"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    END $$`,
  ];
  for (const sql of steps) {
    try { await prisma.$executeRawUnsafe(sql); }
    catch (e: any) { logger.warn(`[migration] chantier : ${e.message}`); }
  }
  logger.info('[migration] VEM Chantier : colonnes et tables créées si absentes');
}

/** Additive and repeatable; exported for the PostgreSQL integration test. */
export async function migrateBriefingNext() {
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "briefing_templates" (
    "id" TEXT PRIMARY KEY, "owner_id" TEXT NOT NULL, "name" TEXT NOT NULL,
    "blueprint" JSONB NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "briefing_templates_owner_id_idx" ON "briefing_templates" ("owner_id")');
  // Additive Studio Next migration. Fail startup if persistence cannot be initialized.
  await prisma.$executeRawUnsafe('ALTER TABLE "briefings" ADD COLUMN IF NOT EXISTS "document" JSONB');
  await prisma.$executeRawUnsafe('ALTER TABLE "briefings" ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0');
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "briefing_publications" (
    "id" TEXT PRIMARY KEY, "briefing_id" TEXT NOT NULL REFERENCES "briefings"("id") ON DELETE CASCADE,
    "revision" INTEGER NOT NULL, "document" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("briefing_id", "revision"))`);

}
