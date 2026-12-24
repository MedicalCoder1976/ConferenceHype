# Specialty X marketing lists

ConferenceHype keeps one merged master list of specialty X accounts for tagging.

- `stories.csv` is the Story Generator chat's working copy.
- `broadcasts.csv` is the Broadcasts chat's working copy.
- `abstracts.csv` is the Abstracts coverage chat's working copy.
- `specialty-x-accounts.csv` is the merged master.

Each chat uploads its updated CSV to its own source file. A GitHub Action then merges the three source copies, together with the current master, into `specialty-x-accounts.csv`. The chats read the master at:

https://raw.githubusercontent.com/MedicalCoder1976/ConferenceHype/main/x-lists/specialty-x-accounts.csv

The merge matches rows by handle, case-insensitive, keeps each handle in only one specialty, keeps the most recent `last_tagged`, `last_original_post_date`, and `confirmed_on` dates, and never drops an existing account just because one source copy is missing it. Name, specialty, or role disagreements keep the more complete value and are recorded in `merge-conflicts.csv`.

If a source copy is invalid (placeholder text, missing or wrong header, empty, truncated, or otherwise unreadable) or is a partial upload with fewer than half of the master's accounts, the merge skips that copy, continues with the remaining valid copies and the current master, and records the skip in the workflow log and in `merge-report.txt`. A valid copy is still merged as before.

The action runs on the 1st of each month, whenever a source CSV changes on `main`, and on manual request. Run it locally with:

```bash
python3 x-lists/merge_specialty_accounts.py
```
