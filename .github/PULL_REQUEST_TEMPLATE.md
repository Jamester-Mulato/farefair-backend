## What changed

<!-- One or two sentences. Link the issue/spec if one exists. -->

## Why

<!-- The user problem or rubric criterion this addresses. -->

## Verification

- [ ] `FAREFAIR_LLM_DISABLED=true npm test` (backend)
- [ ] `npm run security:check`
- [ ] `flutter test` (app)
- [ ] `flutter analyze lib`
- [ ] Manual demo path verified:

## Database / security impact

- [ ] No schema change
- [ ] Migration added and tested
- [ ] Transaction/audit path reviewed
- [ ] No secret or credential committed

## Screenshots / SQL evidence

<!-- Attach a screenshot, EXPLAIN plan, or test output if the change is visible. -->

## Reviewer checklist

- [ ] One purpose; code matches the style of the area.
- [ ] Failure/empty/loading states handled.
- [ ] No fabricated history or copied credential.
- [ ] Documentation updated.
