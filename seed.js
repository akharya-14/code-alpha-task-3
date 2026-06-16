"use strict";

require("dotenv").config();
const bcrypt = require("bcryptjs");
const { init, run, get } = require("../config/db");

async function seed() {
  await init();
  console.log("🌱  Seeding database…");

  const hash = (pw) => bcrypt.hashSync(pw, 10);

  // ── Admin ─────────────────────────────────────────────────────────────────
  if (!get("SELECT id FROM users WHERE email = 'admin@jobboard.dev'")) {
    run("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')",
        ["admin@jobboard.dev", hash("Admin@123")]);
    console.log("  ✅  Admin:     admin@jobboard.dev / Admin@123");
  }

  // ── Employers ─────────────────────────────────────────────────────────────
  const employerData = [
    { email: "hr@techcorp.dev",    name: "TechCorp Solutions",  industry: "Technology",  location: "San Francisco, CA", size: "201-500" },
    { email: "jobs@greenbank.dev", name: "GreenBank Finance",   industry: "Finance",     location: "New York, NY",      size: "501+" },
    { email: "hire@healthplus.dev",name: "HealthPlus Inc",      industry: "Healthcare",  location: "Boston, MA",        size: "51-200" },
  ];

  const empIds = [];
  for (const e of employerData) {
    if (!get("SELECT id FROM users WHERE email = ?", [e.email])) {
      const { lastId: uid } = run(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'employer')",
        [e.email, hash("Pass@1234")]
      );
      const { lastId: eid } = run(
        "INSERT INTO employers (user_id, company_name, industry, location, size, description) VALUES (?, ?, ?, ?, ?, ?)",
        [uid, e.name, e.industry, e.location, e.size, `${e.name} is a leading company in ${e.industry}.`]
      );
      empIds.push(eid);
      console.log(`  ✅  Employer:  ${e.email} / Pass@1234`);
    } else {
      const u = get("SELECT id FROM users WHERE email = ?", [e.email]);
      const emp = get("SELECT id FROM employers WHERE user_id = ?", [u.id]);
      if (emp) empIds.push(emp.id);
    }
  }

  // ── Jobs ──────────────────────────────────────────────────────────────────
  const jobs = [
    { emp: 0, title: "Senior React Developer",      type: "full-time",   location: "San Francisco, CA", cat: "Engineering",  exp_min: 3, sal_min: 120000, sal_max: 160000, skills: ["React","TypeScript","Node.js","GraphQL"] },
    { emp: 0, title: "DevOps Engineer",             type: "full-time",   location: "Remote",            cat: "Engineering",  exp_min: 4, sal_min: 130000, sal_max: 170000, skills: ["AWS","Docker","Kubernetes","CI/CD"] },
    { emp: 0, title: "Product Manager",             type: "full-time",   location: "San Francisco, CA", cat: "Product",      exp_min: 5, sal_min: 140000, sal_max: 180000, skills: ["Roadmapping","Agile","Analytics"] },
    { emp: 1, title: "Financial Analyst",           type: "full-time",   location: "New York, NY",      cat: "Finance",      exp_min: 2, sal_min: 90000,  sal_max: 120000, skills: ["Excel","Financial Modeling","SQL"] },
    { emp: 1, title: "Risk & Compliance Officer",   type: "full-time",   location: "New York, NY",      cat: "Finance",      exp_min: 5, sal_min: 110000, sal_max: 150000, skills: ["Regulatory Compliance","Risk Management"] },
    { emp: 2, title: "Registered Nurse (ICU)",      type: "full-time",   location: "Boston, MA",        cat: "Healthcare",   exp_min: 2, sal_min: 75000,  sal_max: 95000,  skills: ["ICU","Patient Care","EMR Systems"] },
    { emp: 2, title: "Data Analyst Intern",         type: "internship",  location: "Remote",            cat: "Data",         exp_min: 0, sal_min: 25000,  sal_max: 40000,  skills: ["Python","SQL","Tableau"] },
    { emp: 0, title: "Frontend Developer (React)",  type: "contract",    location: "Remote",            cat: "Engineering",  exp_min: 2, sal_min: 80000,  sal_max: 110000, skills: ["React","CSS","JavaScript"] },
  ];

  for (const j of jobs) {
    if (empIds[j.emp]) {
      run(
        `INSERT INTO jobs (employer_id, title, description, location, job_type, experience_min,
          salary_min, salary_max, salary_currency, skills_required, category, requirements, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, 1)`,
        [
          empIds[j.emp], j.title,
          `We are looking for a talented ${j.title} to join our team. You will work on exciting projects and collaborate with a cross-functional team.`,
          j.location, j.type, j.exp_min, j.sal_min, j.sal_max,
          JSON.stringify(j.skills), j.cat,
          `${j.exp_min}+ years of experience. Strong skills in ${j.skills.join(", ")}.`
        ]
      );
    }
  }
  console.log(`  ✅  ${jobs.length} jobs created`);

  // ── Candidates ────────────────────────────────────────────────────────────
  const candidates = [
    { email: "alice@dev.io",   name: "Alice Johnson",  skills: ["React","TypeScript","Node.js"], exp: 5, loc: "San Francisco, CA", headline: "Senior Frontend Developer" },
    { email: "bob@dev.io",     name: "Bob Martinez",   skills: ["Python","SQL","Machine Learning"], exp: 3, loc: "Austin, TX",        headline: "Data Scientist" },
    { email: "carol@dev.io",   name: "Carol Williams", skills: ["AWS","Docker","Kubernetes"],      exp: 6, loc: "Remote",             headline: "DevOps Engineer" },
  ];

  for (const c of candidates) {
    if (!get("SELECT id FROM users WHERE email = ?", [c.email])) {
      const { lastId: uid } = run(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'candidate')",
        [c.email, hash("Pass@1234")]
      );
      run(
        "INSERT INTO candidates (user_id, full_name, location, headline, skills, experience_years) VALUES (?, ?, ?, ?, ?, ?)",
        [uid, c.name, c.loc, c.headline, JSON.stringify(c.skills), c.exp]
      );
      console.log(`  ✅  Candidate: ${c.email} / Pass@1234`);
    }
  }

  console.log("\n🎉  Seed complete!\n");
  process.exit(0);
}

seed().catch(err => { console.error(err); process.exit(1); });
