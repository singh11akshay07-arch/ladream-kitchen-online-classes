# La'Dream Kitchen Online Classes

A Cloudflare Workers + D1 + R2 starter project for a private cooking-class learning portal.

## Included
- Public landing page and contact/registration enquiry details.
- Individual student accounts created by the administrator (no public student self-registration).
- Three access groups: Vegetarian, Non-Vegetarian, and Combined.
- Individual account expiry dates, enforced by the API.
- Recipe-card images displayed in the portal (no download button).
- Lesson videos added by the administrator as a video URL (for example, a Cloudflare Stream playback URL).
- Admin dashboard to create students, publish lessons, and manage access.
- Responsive mobile-first design using the supplied original logo.

## Before deployment
This is a working starter, not a completed commercial launch. Configure the Cloudflare resources and secrets below, test with sample accounts, and replace the sample contact details with the correct La'Dream Kitchen contact information.

### 1. Create Cloudflare resources
From the project directory, using Wrangler:
```bash
npx wrangler d1 create ladream-kitchen-db
npx wrangler r2 bucket create ladream-kitchen-cards
```
Copy the D1 database ID into `wrangler.toml`.

### 2. Configure `wrangler.toml`
Replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the database ID returned by Cloudflare. Ensure the Worker name is unique in your Cloudflare account.

### 3. Create the database tables
```bash
npx wrangler d1 migrations apply ladream-kitchen-db --remote
```

### 4. Add secrets
Set a long, random setup key. You will use it only once to create the first administrator:
```bash
npx wrangler secret put ADMIN_SETUP_KEY
```
You can also add optional contact details as plain text variables in `wrangler.toml`, or edit the public page.

### 5. Deploy
```bash
npm install
npx wrangler deploy
```
The site is served from the `public` folder through the Workers Assets binding.

### 6. Create the first administrator
After deployment, send a POST request to:
`https://YOUR-WORKER-URL/api/setup-admin`

JSON body:
```json
{
  "setupKey": "THE_ADMIN_SETUP_KEY_YOU_SET",
  "fullName": "La'Dream Kitchen Administrator",
  "username": "your-admin-username",
  "password": "A-strong-password"
}
```
This endpoint creates only the first admin. It will refuse to create another if an admin already exists. Keep the setup key private; remove it with `npx wrangler secret delete ADMIN_SETUP_KEY` after the first admin is created.

You can use a REST client such as the Thunder Client extension or an API client to send this one-time request. Do not put the setup key in a public web page or GitHub repository.

## How to use
1. Sign in at `/login.html` using the administrator account.
2. Open `/admin.html`.
3. Create each student and select Vegetarian, Non-Vegetarian, or Combined.
4. Set the student's expiry date.
5. Add a lesson: choose a category, enter a title and recipe text, upload a recipe-card image, and paste the video playback URL.
6. Students sign in at `/login.html` and see lessons allowed by their class and active account dates.

## Important notes
- Students cannot self-register.
- A student's account is blocked after its expiry date. The account and learning history remain in D1 so the administrator can extend the expiry date.
- Recipe cards are served through authenticated API requests and the student interface has no download control. This discourages casual downloading but cannot prevent screenshots or all browser-level saving.
- Video playback uses a URL you provide. For reliable protected playback, use Cloudflare Stream with signed URLs and configure token generation before sharing paid lessons. A public/unlisted video URL can be copied by a student.
- For stronger production protection, add rate limiting, audit logs, backups, email/password reset workflow, and signed video playback.
- Never commit real secrets, student passwords, or private data to GitHub.


## Update: five class categories and student management

Before deploying this update, apply the new D1 migration once:
`npx wrangler d1 execute ladream-kitchen-db --remote --file=migrations/0002_class_categories.sql`

This migration adds class-category columns and backfills existing records. It does not delete existing students, sessions, lessons, or recipe cards.

Then deploy the Worker and upload the updated public files. Keep the existing D1 database and R2 bucket bindings. Do not create a new database or bucket.

Student categories: Vegetarian, Non-Vegetarian, Combined Cooking, Festive Cooking, and Diwali Cooking. Combined Cooking students can view Vegetarian, Non-Vegetarian, and Combined lessons. Festive and Diwali students see their respective category lessons.

The admin dashboard supports editing student name, username, class category, start/expiry dates, and password; activating/deactivating; and deleting student accounts.


## Monthly lesson access update

This update adds month-specific lesson publishing and per-student month permissions.

1. Back up the existing D1 database before deploying.
2. Apply the new migration to the EXISTING database:
   `npx wrangler d1 execute ladream-kitchen-db --remote --file=migrations/0003_monthly_lessons.sql`
3. Deploy the updated Worker and public files.
4. In the Admin Dashboard, create a lesson and choose its month.
5. In Student Accounts, select **Manage months** and enter allowed months as `YYYY-MM`, separated by commas (for example `2026-12, 2027-01`).
6. A student can see a month's lessons only when that month is granted to their account. Access remains until the administrator removes it or deactivates the account.

Existing lessons without a month remain visible as legacy lessons so the update does not unexpectedly hide old content. New lessons require a month. Student expiry dates remain displayed for reference, but do not automatically remove access to already granted monthly lessons; administrators control access through the month permissions and account active switch.


## Installable app (PWA) update
This release includes a Progressive Web App manifest, app icons, service worker, install button, and an offline fallback page. Deploy the complete `public/` directory over HTTPS. On Android, open the website in Chrome and choose Install app (or use the Install App button). The service worker caches only static branding and stylesheet assets; API responses, student/admin pages, passwords, lessons, and private account data are never cached for offline use.
