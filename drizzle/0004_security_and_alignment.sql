-- Fase 2: Security (password auth, anti self-payroll, payroll SoD verifier vs approver)
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE employees ADD COLUMN user_id INTEGER REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_user_id ON employees(user_id);
ALTER TABLE stage_employees ADD COLUMN user_id INTEGER;
ALTER TABLE payroll_runs ADD COLUMN verified_by INTEGER REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stage_payroll_runs ADD COLUMN verified_by INTEGER;
