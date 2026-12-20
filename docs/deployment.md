# Running Kohra locally and on AWS

| Path | Policy | Vision | Intended audience |
| --- | --- | --- | --- |
| [Full Windows setup](../README.md#full-local-setup-with-aws-sam) | SAM local on loopback | Local model or saved predictions | Recorded demo, uploads, CSV, sensor experiments |
| [Docker replay](../JUDGING.md#try-the-decision-in-a-minute-after-setup) | Embedded handler | Saved predictions | Quick evaluation on a laptop or private cloud host |
| [Standalone AWS package](hosted.md) | API Gateway, Lambda and DynamoDB | Saved predictions | Optional synthetic replay with no uploads or live sensors |
| Docker with private Lambda | AWS SDK direct invocation | Saved predictions | Cloud integration |
| [GitHub Pages](https://synthreaper.github.io/Kohra/console/) | In-browser simulation | Saved predictions | Interactive guided demo without an API |

The Pages workflow builds with Vite mode `pages` and runs a Chrome replay test under the project URL prefix before publishing. The demo keeps its run in the current tab. Reloading resets it. Export an audit before reloading to keep a copy. The browser simulation makes no Lambda calls and accepts no uploads or sensor inputs. Normal builds always use the configured API, even when it is unavailable.

## Standalone AWS package

**The submitted experience uses local SAM.** The optional [hosted template](../backend/infra/hosted.yaml) packages the story, console, decision handler and synthetic scenarios. It has no photo, sensor or custom telemetry endpoints. The HTTP API uses IAM by default. A future public deployment needs an explicit choice of Public and a UTC cutoff. The [archive guide](hosted.md) covers costs, access and deletion.

After the local setup, build a fresh archive from the repository root in PowerShell. The packaging script stages only the listed backend files and recognized public assets.

```powershell
npm --prefix frontend run build
$bundle = .venv/Scripts/python backend/tools/package_hosted.py | ConvertFrom-Json
.sam/Scripts/sam validate --lint -t "$($bundle.stage)/template.yaml" --region ap-south-1
.sam/Scripts/sam build -t "$($bundle.stage)/template.yaml" --build-dir "$($bundle.stage)/build" --region ap-south-1
```

The output is `.local/Kohra-AWS-SAM.zip`. To exercise the staged handler and Chrome locally with a disposable DynamoDB Local instance, start Docker and run the following. The test provides a loopback HTTP adapter for API Gateway events. Wait until the database reports it is listening before starting the test.

```powershell
docker run --rm -d --name kohra-review-db -p 127.0.0.1:8037:8000 amazon/dynamodb-local:latest -jar DynamoDBLocal.jar -inMemory -sharedDb
docker logs kohra-review-db
.venv/Scripts/python tests/hosted_browser.py "$($bundle.stage)/package"
docker stop kohra-review-db
```

The browser test sends six concurrent claims for one warning, checks one success, opens the story, starts the console, checks both threshold values, downloads an audit and verifies expiry and recovery. The separate SAM local Lambda test uses a shared Docker network with the database reachable as `kohra-review-db:8000`. The emulator explicitly uses dummy credentials and a local database endpoint.

The next section describes an alternative private Docker host with a separate policy function. It is independent of the standalone package.

## Private cloud demo

Use one Linux Docker host, for example a private EC2 instance. Keep port 8765 on loopback. Use an existing authenticated SSH or Session Manager tunnel, or an authenticated HTTPS reverse proxy with request limits. The browser requires a secure context for audio-related workflows and random session IDs. Serve the app at the origin root. Never expose the raw API or SAM development ports. The session header only separates tabs.

With the repository on the host, build the [same Docker image](../Dockerfile) as in the judge guide. For an embedded demo, use the judge command unchanged. For AWS execution, review the target account, region, permissions, cost and cleanup first.

1. On a machine with AWS SAM CLI and a scoped deployment role, run the following from the repository root. Use the dedicated [cloud template](../backend/infra/cloud.yaml). The local template defines a development HTTP route. The cloud stack has no public API, function URL or inbound trigger.

   ```sh
   sam validate --lint -t backend/infra/cloud.yaml --region ap-south-1
   sam deploy --guided --template-file backend/infra/cloud.yaml --stack-name kohra-judge --region ap-south-1 --confirm-changeset
   ```

   Review the change set for the function, generated execution role and seven-day log group. Packaging may create a managed S3 bucket. Decline saving local config in the checkout. Check the stack output named **FunctionArn**.

2. Give the container workload role only `lambda:InvokeFunction` on that exact ARN. Ensure its temporary credentials are available via the AWS SDK credential chain, with network access to the regional Lambda service. Keep keys out of the image and browser. Set KOHRA_FUNCTION in the host shell to the stack output.

   ```sh
   docker run --rm --name kohra -p 127.0.0.1:8765:8765 \
     -e KOHRA_POLICY=lambda -e AWS_DEFAULT_REGION=ap-south-1 \
     -e KOHRA_FUNCTION="${KOHRA_FUNCTION:?Set the stack FunctionArn}" kohra-demo
   ```

3. Through your tunnel, visit [health](http://127.0.0.1:8765/api/health). Expect execution **lambda**, policy **ready** and vision **disabled**. Open [Dispatch](http://127.0.0.1:8765/console/), run the [four checks](../JUDGING.md#try-the-decision-in-a-minute-after-setup) and export the audit. Check the run and sample against the Lambda logs. An invocation failure must leave the decision unknown. There is no automatic switch to embedded mode.

## Operations and cleanup

- Keep one replica and one Uvicorn worker. Sessions, deadlines and claims are coordinated in one process. Restarting ends sessions. The default container stores SQLite in its writable layer. Export results before stopping. Removing the container discards that layer.
- The image disables photo, station and recording submissions. Only synthetic replay observations and identifiers go to the policy. Lambda logs include run IDs and decisions. Restrict log access. Monitor storage, invocations and costs. Set a budget alert and stop the demo when judging ends.
- Stop with `docker stop kohra`. Remove the optional stack with `sam delete --stack-name kohra-judge --region ap-south-1` after confirming the account and resources. Review packaging artifacts, log groups and any separately created host, access role and networking for cleanup.
- This is a single-host demonstration. Public multi-tenant operation would require authentication, per-user authorization, rate limits, bounded retention and shared transactional state.
