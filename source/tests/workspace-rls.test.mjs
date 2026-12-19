import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("workspace RLS isolates accounts and rejects stale and direct writes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to anon, authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      insert into auth.users values
        ('00000000-0000-0000-0000-000000000001'),
        ('00000000-0000-0000-0000-000000000002');
    `);
    await db.exec(await readFile("supabase/migrations/20261130000000_workspaces.sql", "utf8"));
    await db.exec(await readFile("supabase/migrations/20261130000001_preserve_territories.sql", "utf8"));
    const data = JSON.stringify({
      prospects: [],
      deletedSampleIds: [],
      businessProfile: null,
      territories: [{ id: "area", name: "First territory", points: [{ lat: 1, lon: 1 }, { lat: 1, lon: 2 }, { lat: 2, lon: 2 }] }],
    });
    const first = "00000000-0000-0000-0000-000000000001";
    const second = "00000000-0000-0000-0000-000000000002";
    const identity = async (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);

    await db.exec("set role authenticated");
    await identity(first);
    await assert.rejects(db.query("select public.save_workspace('{}'::jsonb, 0)"), /Invalid workspace data/);
    assert.equal((await db.query("select public.save_workspace($1::jsonb, 0) as version", [data])).rows[0].version, 1);
    assert.equal((await db.query("select data->'territories'->0->>'name' as name from public.workspaces")).rows[0].name, "First territory");
    const oldClient = JSON.stringify({ prospects: [], deletedSampleIds: [], businessProfile: null });
    await assert.rejects(db.query("select public.save_workspace($1::jsonb, 1)", [oldClient]), /Update the app before saving/);
    await assert.rejects(db.query("select public.save_workspace($1::jsonb, 1)", [JSON.stringify({ prospects: [], deletedSampleIds: [], businessProfile: null, territories: null })]), /Invalid workspace data/);
    assert.equal((await db.query("select data->'territories'->0->>'name' as name from public.workspaces")).rows[0].name, "First territory");
    await assert.rejects(db.query("select public.save_workspace($1::jsonb, 0)", [data]), /WORKSPACE_CONFLICT/);
    await assert.rejects(db.exec("update public.workspaces set data = '{}'"), /permission denied/);
    await assert.rejects(db.exec(`insert into public.workspaces (owner_id, data) values ('${second}', '{}')`), /permission denied/);
    assert.equal((await db.query("select owner_id from public.workspaces")).rows[0].owner_id, first);

    await identity(second);
    assert.equal((await db.query("select owner_id from public.workspaces")).rows.length, 0);
    await assert.rejects(db.query("select public.save_workspace($1::jsonb, 1)", [data]), /WORKSPACE_CONFLICT/);
    assert.equal((await db.query("select public.save_workspace($1::jsonb, 0) as version", [data])).rows[0].version, 1);
    assert.deepEqual((await db.query("select owner_id from public.workspaces")).rows.map((row) => row.owner_id), [second]);
    assert.equal((await db.query("select public.save_workspace($1::jsonb, 1) as version", [data])).rows[0].version, 2);
    await assert.rejects(db.query("select public.save_workspace($1::jsonb, 1)", [data]), /WORKSPACE_CONFLICT/);

    await db.exec("reset role; set role anon");
    await assert.rejects(db.query("select public.save_workspace($1::jsonb, 0)", [data]), /permission denied/);
    await assert.rejects(db.exec("select * from public.workspaces"), /permission denied/);
  } finally {
    await db.close();
  }
});
