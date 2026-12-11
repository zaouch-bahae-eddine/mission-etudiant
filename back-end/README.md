<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Google authentication

Google login is available through `POST /auth/google/login`. The client must
first obtain a Google ID token, then send it to the API:

```http
POST /auth/google/login
Content-Type: application/json

{
  "idToken": "<google-id-token>"
}
```

Configure the Google OAuth client ID in the environment before starting the
API:

```env
GOOGLE_CLIENT_ID=<your-google-oauth-client-id>
```

The API validates the token audience and signature with Google. If the Google
account is not already linked to a user, it creates one using the Google
subject (`sub`) as the provider ID. A successful request returns an access
token and a refresh token, just like the regular login flow. Invalid or
expired Google ID tokens return `401 Unauthorized`.

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Traces de développement avec Jaeger

Depuis `back-end`, démarrez les services locaux avec
`docker compose up -d jaeger redis postgres-statements`. Compose redémarre
PostgreSQL avec `pg_stat_statements` préchargé et installe l’extension dans
`nestjs_db`, y compris si le volume existe déjà.

Ajoutez ces variables au fichier `.env` du back-end, puis démarrez l’API
avec `npm run start:dev` et, si nécessaire, le worker avec `npm run start:worker:dev`.

```dotenv
OTEL_SDK_DISABLED=false
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318
```

Pour une API lancée avec `npm run start:dev` sur la machine hôte, utilisez
`127.0.0.1`. Le nom `jaeger` est résolu uniquement depuis le réseau Docker
Compose. Si le service n’apparaît pas dans Jaeger, vérifiez l’adresse OTLP,
redémarrez l’API, puis appelez `GET http://127.0.0.1:3000/categories` et
attendez quelques secondes avant de rechercher la trace.

Le traçage est désactivé par défaut. Supprimez `OTEL_SDK_DISABLED` ou mettez-la
à `true`, puis redémarrez le processus pour le désactiver.

Dans [Jaeger](http://127.0.0.1:16686), sélectionnez `mission-etudiant-api` ou
`mission-etudiant-worker`. Les traces incluent HTTP, les requêtes Sequelize
via le pilote PostgreSQL `pg` et les commandes ioredis. Deux appels successifs
sur une même liste mise en cache permettent d’observer `cache.miss` puis
`cache.hit`. Le filtre `cache.module` identifie le module appelant.
Jaeger conserve les traces en mémoire jusqu’au redémarrage du conteneur.

Pour classer les requêtes par fréquence, ouvrez
`docker compose exec postgres psql -U dev -d nestjs_db` et exécutez

```sql
SELECT calls, round(total_exec_time::numeric, 2) AS total_ms,
       round(mean_exec_time::numeric, 2) AS mean_ms, query
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
ORDER BY calls DESC, total_exec_time DESC
LIMIT 20;
```

## Redis Insight en développement

Depuis `back-end`, lancez `docker compose up -d redisinsight`, puis ouvrez
[Redis Insight](http://127.0.0.1:5540). Au premier lancement, acceptez les
conditions dans l’interface. Compose préconfigure la connexion
`mission-etudiant-dev` vers `redis:6379`. Si elle n’apparaît pas dans la liste,
ajoutez une connexion avec l’hôte `redis` et le port `6379`.

## Student verification OCR

The verification worker sends identity images and school certificate PDFs to
the OCR API during student verification. Set `OCR_API_URL` to the service's
base URL. It defaults to `http://127.0.0.1:8001` for a worker running on the host.
Start the local service with `docker compose up -d ocr-api`, or point the worker
at your existing deployment. Use `http://ocr-api:8001` for a worker on the same
Compose network.

Set `VERIFICATION_TEST_OCR_API_URL` to enable the live OCR smoke test in the
student verification suite.

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

This project is already instrumented. To connect it, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It writes the app key and secret into `.env` and makes every `nest start` script (`start`, `start:dev`, `start:debug`) load it. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand: create an application and an API key at [observe.nestjs.com](https://observe.nestjs.com), and set the pair as `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment the app runs in.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
