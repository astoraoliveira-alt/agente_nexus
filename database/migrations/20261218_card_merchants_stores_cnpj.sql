-- Migration: 20261218_card_merchants_stores_cnpj.sql
-- Purpose: Add business identifier CNPJ to card_merchants (matriz) and card_stores (filial)
-- while keeping UUID as internal PK and clean short slug for cashier QR Codes.

ALTER TABLE public.card_merchants
  ADD COLUMN IF NOT EXISTS cnpj text;

ALTER TABLE public.card_stores
  ADD COLUMN IF NOT EXISTS cnpj text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_card_merchants_tenant_cnpj
  ON public.card_merchants (tenant_id, cnpj)
  WHERE cnpj IS NOT NULL AND cnpj <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_card_stores_tenant_cnpj
  ON public.card_stores (tenant_id, cnpj)
  WHERE cnpj IS NOT NULL AND cnpj <> '';

-- Seed CNPJs demonstrativos nos mercados/lojas de exemplo da Afinz (apenas se vazios)
UPDATE public.card_merchants
SET cnpj = '12345678000190'
WHERE code = 'BOM-PRECO' AND (cnpj IS NULL OR cnpj = '');

UPDATE public.card_merchants
SET cnpj = '98765432000110'
WHERE code = 'VIZINHANCA' AND (cnpj IS NULL OR cnpj = '');

UPDATE public.card_stores
SET cnpj = '12345678000190'
WHERE qr_code_slug = 'AFZ-BP-001' AND (cnpj IS NULL OR cnpj = '');

UPDATE public.card_stores
SET cnpj = '98765432000110'
WHERE qr_code_slug = 'AFZ-VZ-001' AND (cnpj IS NULL OR cnpj = '');
