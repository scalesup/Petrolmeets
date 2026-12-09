# Supabase Auth email templates (PetrolMeets brand)

Paste each file into Supabase → Authentication → Emails → Templates (Message body, "Source" view):

| File | Template | Suggested subject |
|---|---|---|
| 1-confirm-signup.html | Confirm signup | Confirm your PetrolMeets email |
| 2-magic-link.html | Magic Link | Your PetrolMeets sign-in link |
| 3-reset-password.html | Reset Password | Reset your PetrolMeets password |
| 4-change-email.html | Change Email Address | Confirm your new PetrolMeets email |
| 5-invite.html | Invite user | You're invited to PetrolMeets |
| 6-reauthentication.html | Reauthentication | Your PetrolMeets confirmation code |

Placeholders like {{ .ConfirmationURL }}, {{ .Token }} and {{ .NewEmail }} are filled in by Supabase. Leave them exactly as written.
