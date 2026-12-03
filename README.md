# TibaBook API (Express + pg, single clinic)

## Setup
    cp .env.example .env      # set JWT_SECRET and DATABASE_URL (your Supabase connection string)
    npm install
    npm run db:migrate        # applies db/schema.sql (skip if you already ran it in the Supabase SQL Editor)
    npm run db:seed           # optional demo clinic, doctors, patient (run once)
    npm run dev               # http://localhost:4000

## Endpoints
| Method | Path | Auth |
|---|---|---|
| POST | /auth/register, /auth/login | none |
| GET | /auth/me | any |
| GET | /clinic | none |
| GET | /doctors?q=&specialty= , /doctors/specialties, /doctors/:id | none |
| GET | /doctors/:id/slots?date=YYYY-MM-DD | none |
| POST | /appointments {doctorId,date,startsAt,reason} | patient |
| GET | /appointments/mine | patient |
| PATCH | /appointments/:id/cancel | patient |
| GET | /appointments/doctor | doctor |
| PATCH | /appointments/:id/status {status} | doctor |

Double booking is blocked by a partial unique index on (doctor_id, starts_at).
Set CLINIC_TZ_OFFSET to your clinic's UTC offset (default +03:00, Nairobi).
