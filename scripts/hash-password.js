#!/usr/bin/env node
/**
 * MIA HQ — Password Hash Generator (scrypt)
 * Menghasilkan hash aman untuk variabel OFFICE_ADMIN_PASSWORD_HASH di file .env.
 *
 * Cara pakai:
 *   node scripts/hash-password.js "PasswordKuatAnda123!"
 * atau via Docker (jika Node tidak terpasang di host):
 *   docker run --rm -v "${PWD}/scripts:/scripts" node:22.12-alpine node /scripts/hash-password.js "PasswordKuatAnda123!"
 */

const crypto = require('crypto');

const password = process.argv[2];

if (!password || password.length < 12) {
  console.error('Error: Masukkan password minimal 12 karakter sebagai argumen.');
  console.error('Contoh: node scripts/hash-password.js "GantiPasswordKuatMin12Char!"');
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString('hex');
const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
const hash = `scrypt$${salt}$${derived}`;

console.log('\nSalin baris berikut ke file .env Anda (WAJIB diapit kutip tunggal agar tanda $ tidak diubah Docker Compose):\n');
console.log(`OFFICE_ADMIN_PASSWORD_HASH='${hash}'`);
console.log('\nTips: Untuk generate OFFICE_SESSION_SECRET (64 karakter hex):');
console.log(`OFFICE_SESSION_SECRET=${crypto.randomBytes(32).toString('hex')}\n`);
