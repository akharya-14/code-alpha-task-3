# 🏢 Job Board Platform — Express.js + SQLite

A full-featured Job Board REST API with employers, candidates, job listings, resume uploads, applications, notifications, and an admin panel.

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
# Edit .env if needed (defaults work out of the box)

# 3. Seed demo data (optional but recommended)
npm run seed

# 4. Start the server
npm start        # production
npm run dev      # development (auto-restart on save)
```

Server runs at → **http://localhost:4000**

---

## Demo Accounts (after npm run seed)

| Role      | Email                   | Password   |
|-----------|-------------------------|------------|
| Admin     | admin@jobboard.dev      | Admin@123  |
| Employer  | hr@techcorp.dev         | Pass@1234  |
| Employer  | jobs@greenbank.dev      | Pass@1234  |
| Candidate | alice@dev.io            | Pass@1234  |
| Candidate | bob@dev.io              | Pass@1234  |

---

## Project Structure

```
jobboard/
├── server.js               ← Entry point
├── .env                    ← Environment variables
├── config/
│   └── db.js               ← SQLite init + query helpers
├── middleware/
│   ├── auth.js             ← JWT authenticate / authorize
│   └── upload.js           ← Multer file upload config
├── routes/
│   ├── auth.js             ← Register, login, profile
│   ├── jobs.js             ← Job CRUD + search/filter
│   ├── candidates.js       ← Candidate profile + resumes + saved jobs
│   ├── employers.js        ← Employer profile + dashboard
│   ├── applications.js     ← Apply, track, update status
│   ├── notifications.js    ← In-app notifications
│   └── admin.js            ← Admin panel + reporting
├── utils/
│   ├── notify.js           ← Notification helper
│   └── seed.js             ← Demo data seeder
└── uploads/
    └── resumes/            ← Uploaded resume files
```

---

## Database Schema

```
users          → auth + roles (admin / employer / candidate)
employers      → company profile (linked to user)
candidates     → personal profile (linked to user)
resumes        → uploaded files (linked to candidate)
jobs           → job listings (linked to employer)
applications   → job applications (candidate ↔ job)
saved_jobs     → bookmarked jobs (candidate ↔ job)
notifications  → in-app alerts
```

---

## API Reference

### Auth  `/api/auth`
| Method | Route             | Auth     | Description                  |
|--------|-------------------|----------|------------------------------|
| POST   | /register         | –        | Register employer or candidate |
| POST   | /login            | –        | Login → returns JWT token    |
| GET    | /me               | Any      | Get own profile              |
| PATCH  | /password         | Any      | Change password              |

**Register employer:**
```json
POST /api/auth/register
{
  "email": "ceo@myco.com",
  "password": "Secret@123",
  "role": "employer",
  "name": "My Company",
  "industry": "Technology",
  "location": "New York, NY",
  "size": "11-50"
}
```

**Register candidate:**
```json
POST /api/auth/register
{
  "email": "dev@example.com",
  "password": "Secret@123",
  "role": "candidate",
  "name": "Jane Smith",
  "location": "Remote"
}
```

**Using the token:**
```
Authorization: Bearer <your_jwt_token>
```

---

### Jobs  `/api/jobs`
| Method | Route              | Auth          | Description                  |
|--------|--------------------|---------------|------------------------------|
| GET    | /                  | Optional      | Search & filter jobs         |
| GET    | /categories        | –             | List job categories          |
| GET    | /employer/mine     | Employer      | My job listings              |
| GET    | /:id               | Optional      | Job detail + view count      |
| POST   | /                  | Employer      | Post a new job               |
| PATCH  | /:id               | Employer      | Update job listing           |
| DELETE | /:id               | Employer/Admin| Delete job                   |

**Search filters:**
```
GET /api/jobs?q=react&location=remote&job_type=full-time&category=Engineering
             &experience_min=2&salary_min=80000&sort=newest&page=1&limit=10
```

**Post a job:**
```json
POST /api/jobs
{
  "title": "Senior Backend Developer",
  "description": "Join our growing team...",
  "location": "Remote",
  "job_type": "full-time",
  "experience_min": 4,
  "salary_min": 120000,
  "salary_max": 160000,
  "skills_required": ["Node.js", "PostgreSQL", "Docker"],
  "category": "Engineering",
  "deadline": "2024-12-31"
}
```

---

### Applications  `/api/applications`
| Method | Route                  | Auth          | Description                  |
|--------|------------------------|---------------|------------------------------|
| POST   | /                      | Candidate     | Apply for a job              |
| GET    | /mine                  | Candidate     | My applications              |
| GET    | /job/:jobId            | Employer/Admin| Applications for a job       |
| GET    | /:id                   | Any (own)     | Single application detail    |
| PATCH  | /:id/status            | Employer/Admin| Update application status    |
| PATCH  | /:id/withdraw          | Candidate     | Withdraw application         |

**Apply for a job:**
```json
POST /api/applications
{
  "job_id": 1,
  "resume_id": 2,
  "cover_letter": "I am excited to apply for this role..."
}
```

**Update status (employer):**
```json
PATCH /api/applications/5/status
{
  "status": "shortlisted",
  "employer_notes": "Strong candidate, schedule interview"
}
```

**Status flow:**
```
applied → reviewing → shortlisted → interview → offered
                                              ↘ rejected
(candidate can withdraw at any stage before offered/rejected)
```

---

### Candidates  `/api/candidates`
| Method | Route                     | Auth      | Description              |
|--------|---------------------------|-----------|--------------------------|
| GET    | /profile                  | Candidate | Get own profile          |
| PATCH  | /profile                  | Candidate | Update profile           |
| POST   | /resumes                  | Candidate | Upload resume (PDF/DOC)  |
| GET    | /resumes                  | Candidate | List my resumes          |
| DELETE | /resumes/:id              | Candidate | Delete resume            |
| PATCH  | /resumes/:id/primary      | Candidate | Set primary resume       |
| GET    | /saved-jobs               | Candidate | My saved jobs            |
| POST   | /saved-jobs/:jobId        | Candidate | Toggle save/unsave job   |

**Upload resume (multipart/form-data):**
```
POST /api/candidates/resumes
Content-Type: multipart/form-data

Field: resume (file) — PDF, DOC, DOCX, max 5MB
Field: is_primary (string) — "true" or "false"
```

---

### Employers  `/api/employers`
| Method | Route                    | Auth     | Description              |
|--------|--------------------------|----------|--------------------------|
| GET    | /:id                     | –        | Public employer profile  |
| PATCH  | /profile                 | Employer | Update own profile       |
| GET    | /dashboard/stats         | Employer | My dashboard stats       |

---

### Notifications  `/api/notifications`
| Method | Route                  | Auth | Description              |
|--------|------------------------|------|--------------------------|
| GET    | /                      | Any  | Get notifications        |
| PATCH  | /:id/read              | Any  | Mark one as read         |
| PATCH  | /read-all              | Any  | Mark all as read         |
| DELETE | /:id                   | Any  | Delete notification      |

```
GET /api/notifications?unread_only=true&page=1&limit=20
```

---

### Admin  `/api/admin`
| Method | Route                    | Auth  | Description              |
|--------|--------------------------|-------|--------------------------|
| GET    | /stats                   | Admin | Platform statistics      |
| GET    | /users                   | Admin | All users (paginated)    |
| PATCH  | /users/:id               | Admin | Update user (role/status)|
| DELETE | /users/:id               | Admin | Delete user              |
| GET    | /jobs                    | Admin | All jobs                 |
| PATCH  | /jobs/:id/toggle         | Admin | Toggle job active status |
| GET    | /applications            | Admin | All applications         |
| POST   | /create-admin            | Admin | Create another admin     |

---

## Using with Postman / Thunder Client

1. **Login** → `POST /api/auth/login` → copy `token`
2. **Add header** to all subsequent requests:
   ```
   Authorization: Bearer <token>
   ```
3. For resume upload use **form-data** body type, not JSON

---

## Environment Variables (`.env`)

| Variable          | Default                        | Description              |
|-------------------|--------------------------------|--------------------------|
| PORT              | 4000                           | Server port              |
| BASE_URL          | http://localhost:4000          | Public base URL          |
| JWT_SECRET        | changeme                       | JWT signing secret       |
| JWT_EXPIRES_IN    | 7d                             | Token expiry             |
| DB_PATH           | ./jobboard.db                  | SQLite file location     |
| UPLOAD_PATH       | ./uploads/resumes              | Resume storage dir       |
| MAX_FILE_SIZE_MB  | 5                              | Max upload size          |
