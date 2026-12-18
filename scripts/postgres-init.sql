-- Creates the application role and databases for local development and tests.
-- The role is deliberately not a superuser and cannot bypass row level security.
CREATE ROLE moult LOGIN PASSWORD 'moult' NOSUPERUSER NOBYPASSRLS NOCREATEROLE;
CREATE DATABASE moult OWNER moult;
CREATE DATABASE moult_test OWNER moult;
