# zoona.com

이 저장소는 zoona.com의 생성된 정적 파일이다. `public/`은 생성 스크립트가 만든 결과이므로 직접 고치지 않는다.

`src/worker.js`는 `/api/*`만 받는 Worker다. 방문 통계 이벤트를 Workers Analytics Engine에 적는다. IP, 쿠키, User-Agent 원문, 방문자 식별자는 적지 않는다. 이 파일도 생성 스크립트가 복사한 것이다.
