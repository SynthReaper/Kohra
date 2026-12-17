# Delivery and review responsibilities

| Work | Implementation owner | Independent reviewer | Acceptance evidence |
| --- | --- | --- | --- |
| Python policy, Lambda, SAM, local setup | Aditya Goyal [@SynthReaper](https://github.com/SynthReaper) | Jatin Pandey [@JayDev-27](https://github.com/JayDev-27) | SAM trace, boundary and fleet tests |
| Input validation, model, SQLite and audit | Aditya | Jatin | Frame hash, stream rejection checks and redacted export |
| Dispatcher UI, corridor, upload and browser audio | Jatin | Aditya | Narrow and wide layouts, selected-cab receipt, blocked playback |
| Video and captions | Jatin | Aditya checks AWS claims | Under three minutes, intelligible warning and labelled evidence |
| Release | Both | Cross-check one another | Signed-out access, licences and checks at the submitted revision |

This is a responsibility matrix. No review, commit, publication or event check-in is attributed to either participant by this file.

Use small feature branches and pull requests. GitHub CODEOWNERS routes reviews when both handles have repository write access. Configure required checks and one independent approval in GitHub after collaborators accept access. Do not represent assigned work as reviewed until the reviewer actually checks it.
