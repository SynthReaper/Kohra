# Optional AWS package

The Winter Hacks submission runs locally through SAM. This separate archive contains a deployable synthetic replay, not local model weights or personal observations. No account or public URL is included. The template creates an HTTP API, a Python Lambda, an execution role, a seven-day log group and a pay-per-request DynamoDB table for disposable replay state. The API and story share one origin.

## Inspect without deploying

Unzip the archive and work beside template.yaml. With the AWS SAM CLI installed, run the following commands.

```sh
sam validate --lint -t template.yaml --region ap-south-1
sam build -t template.yaml
```

The Lambda uses the Python runtime SDK. Static assets are inside the package. The synthetic replay executes the same Python decision handler with hash-checked saved predictions. Images, station data, cameras, serial devices and arbitrary vehicle uploads cannot be submitted to this API. Session tokens are generated per browser tab. The service stores a digest of each token. A conditional write prevents two workers claiming the same warning.

## Optional release by the account owner

After reviewing the account, region, budget, end time and change set, use SAM guided deployment from this directory. This step creates billable resources.

```sh
sam deploy --guided -t template.yaml --stack-name kohra-demo --region ap-south-1 --confirm-changeset
```

- Set EndEpoch to a future UTC Unix time in seconds. The handler returns HTTP 410 after that time. Set Access to Public only when publishing the synthetic demo. The default IAM mode expects signed requests and will not serve an ordinary browser.
- Review the generated role, gateway permissions, log retention and packaging bucket before executing the change set. A budget alert and API throttling are useful operational controls. Neither caps total spending.
- Open the stack output Url, then console/. Check api/health for execution lambda and vision disabled. Start a replay and inspect the policy comparison. Expect one start in A and none in B or C. Wait for Unknown and restore the feed. The count should remain one. A second tab has independent state.
- Session access expires after 30 minutes or the configured end time, whichever comes first. DynamoDB TTL cleanup is asynchronous. Export the audit before closing the tab. The application expiry check does not delete infrastructure or stop metered requests.
- When finished, confirm the account and region, then use `sam delete --stack-name kohra-demo --region ap-south-1`. Deletion removes the disposable session table and logs. Review any remaining packaging bucket or objects separately.

## Limits

This is a rate-limited hackathon simulation. The hosted version accepts only the bundled scenarios. A synthetic alert and browser receipt cannot establish real-world safety. Regional latency may affect timing. The full Windows setup remains independent of the hosted service.
