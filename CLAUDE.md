# 로키 픽업 — 작업 메모

- **로키아트 영문 표기는 `Loki Art` (L).** `Roki`(R) 아님. 로고·화면 글자 모두 LOKI.
  (저장소 이름 `rokipickup`은 예전 이름이라 그대로 둠)
- 사용자는 대표님(운전자). 쉬운 말로, 짧게.
- 앱은 `index.html` 하나 (GitHub Pages, main 브랜치에서 배포).
- 구글 캘린더·시트는 Apps Script(`apps-script/Code.gs` 사본)로 읽고 씀. 공개 저장소라 비밀번호(TOKEN)는 절대 커밋하지 않기.
- 앱의 `SYNC_BASE`(index.html)는 지금 쓰는 Apps Script 배포 주소. Apps Script는 **새 배포를 만들지 말고 기존 배포를 새 버전으로 수정**(clasp `deploy -i <배포ID>`). 새 배포를 만들면 `SYNC_BASE`도 바꿔야 함.
- 폰에 비밀번호가 없으면 앱이 확인 코드(4글자)를 보여주고, 시트 `기기` 탭에 줄이 생김 → 그 줄 E칸에 `O` 적으면 자동 연결. 앱 문제는 시트 `로그` 탭의 "앱 진단" 줄에 자동 기록됨.
