import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import { Construct } from 'constructs';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as ecrAssets from 'aws-cdk-lib/aws-ecr-assets';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import * as path from 'path';

/**
 * CTF-arisksec v2 API infrastructure.
 *
 * Important identity boundary:
 * - The existing Cognito User Pool and public browser App Client are imported.
 * - This stack does NOT create, replace, or configure Cognito users, clients, or groups.
 * - The existing `platform-admins` group must already exist in that User Pool.
 */
export class CtfArisksecStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const stack = cdk.Stack.of(this);
    const region = stack.region;

    // ---------------------------------------------------------------------
    // Deployment configuration and fail-fast validation
    // ---------------------------------------------------------------------
    const frontendOriginInput =
      process.env.FRONTEND_ORIGIN || 'https://www.aryanaryal.com.np';
    let frontendUrl: URL;

    try {
      frontendUrl = new URL(frontendOriginInput);
    } catch {
      throw new Error('FRONTEND_ORIGIN must be a valid HTTPS origin.');
    }

    if (
      frontendUrl.protocol !== 'https:' ||
      frontendUrl.username ||
      frontendUrl.password ||
      frontendUrl.pathname !== '/' ||
      frontendUrl.search ||
      frontendUrl.hash
    ) {
      throw new Error(
        'FRONTEND_ORIGIN must be an HTTPS origin without a path, query, or fragment.',
      );
    }

    const frontendOrigin = frontendUrl.origin;
    const frontendHostname = frontendUrl.hostname.toLowerCase();
    const apiDomain = (
      process.env.API_DOMAIN || 'api.aryanaryal.com.np'
    ).trim().toLowerCase();
    const certificateArn = process.env.API_CERTIFICATE_ARN?.trim();

    if (!certificateArn) {
      throw new Error(
        'Set API_CERTIFICATE_ARN to an issued ACM certificate in this stack region.',
      );
    }

    if (
      region !== 'us-west-2' &&
      process.env.ALLOW_NON_OREGON_REGION !== 'true'
    ) {
      throw new Error(
        'This project is configured for us-west-2. Set ALLOW_NON_OREGON_REGION=true only when deliberately deploying elsewhere.',
      );
    }

    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i.test(apiDomain)) {
      throw new Error('API_DOMAIN must be a valid DNS hostname without a scheme or path.');
    }

    if (apiDomain === frontendHostname) {
      throw new Error('API_DOMAIN must be a separate hostname from FRONTEND_ORIGIN.');
    }

    const certificateMatch = certificateArn.match(
      /^arn:[^:]+:acm:([^:]+):[0-9]{12}:certificate\/[A-Za-z0-9-]+$/,
    );
    if (!certificateMatch || certificateMatch[1] !== region) {
      throw new Error(
        'API_CERTIFICATE_ARN must be a valid ACM certificate ARN in this stack region.',
      );
    }

    const existingUserPoolId = process.env.COGNITO_USER_POOL_ID?.trim();
    const existingClientId = process.env.COGNITO_CLIENT_ID?.trim();

    if (!existingUserPoolId) {
      throw new Error(
        'Set COGNITO_USER_POOL_ID to your existing Cognito User Pool ID.',
      );
    }

    if (!existingClientId) {
      throw new Error(
        'Set COGNITO_CLIENT_ID to the existing public web App Client ID.',
      );
    }

    if (!existingUserPoolId.startsWith(`${region}_`)) {
      throw new Error(
        `COGNITO_USER_POOL_ID must belong to ${region}; received a different region prefix.`,
      );
    }

    if (!/^[A-Za-z0-9]{1,128}$/.test(existingClientId)) {
      throw new Error('COGNITO_CLIENT_ID has an invalid format.');
    }

    const rpId = (
      process.env.WEBAUTHN_RP_ID || frontendHostname.replace(/^www\./, '')
    ).trim().toLowerCase();
    const hostnamePattern =
      /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i;

    if (!hostnamePattern.test(rpId)) {
      throw new Error('WEBAUTHN_RP_ID must be a valid DNS hostname.');
    }

    if (frontendHostname !== rpId && !frontendHostname.endsWith(`.${rpId}`)) {
      throw new Error(
        'WEBAUTHN_RP_ID must be the frontend hostname or one of its parent domains.',
      );
    }

    const issuerContactEmail =
      process.env.ISSUER_CONTACT_EMAIL || 'security@aryanaryal.com.np';
    const adminGroupName = 'platform-admins';
    const desiredTaskCount = Number(process.env.API_TASK_COUNT ?? '1');
    const enableEcsExec = process.env.ENABLE_ECS_EXEC === 'true';

    if (
      !Number.isInteger(desiredTaskCount) ||
      desiredTaskCount < 1 ||
      desiredTaskCount > 20
    ) {
      throw new Error('API_TASK_COUNT must be an integer between 1 and 20.');
    }

    // ---------------------------------------------------------------------
    // Existing Cognito identity resources — import only; never recreate them
    // ---------------------------------------------------------------------
    const userPool = cognito.UserPool.fromUserPoolId(
      this,
      'ExistingCompetitorIdentity',
      existingUserPoolId,
    );

    const client = cognito.UserPoolClient.fromUserPoolClientId(
      this,
      'ExistingCompetitorWebClient',
      existingClientId,
    );

    // This is an identifier only. Do not create a CfnUserPoolGroup here:
    // the platform-admins group is managed in the existing User Pool.

    // ---------------------------------------------------------------------
    // Network: public ALB, application endpoints, isolated database
    // ---------------------------------------------------------------------
    const vpc = new ec2.Vpc(this, 'CtfVpc', {
      maxAzs: 2,
      // No NAT gateway: the Rails tasks use only the explicit AWS VPC
      // endpoints below. This removes general outbound internet routing.
      natGateways: 0,
      subnetConfiguration: [
        { name: 'public', subnetType: ec2.SubnetType.PUBLIC },
        // Application and database ENIs share an isolated subnet tier; their
        // separate security groups enforce service-to-database boundaries.
        { name: 'private', subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      ],
    });

    // Resolve the AWS-managed regional S3 prefix list through CDK context lookup.
    // This avoids hard-coding an AWS-maintained prefix-list ID in source control.
    const s3ManagedPrefixList = ec2.PrefixList.fromLookup(
      this,
      'RegionalS3ManagedPrefixList',
      { prefixListName: `com.amazonaws.${region}.s3` },
    );

    const albSg = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
      vpc,
      description: 'Public HTTPS entry point; outbound only to Rails tasks',
      allowAllOutbound: false,
    });
    albSg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'HTTPS');
    albSg.addIngressRule(ec2.Peer.anyIpv6(), ec2.Port.tcp(443), 'HTTPS IPv6');
    albSg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'HTTP redirect only');
    albSg.addIngressRule(ec2.Peer.anyIpv6(), ec2.Port.tcp(80), 'HTTP redirect only IPv6');

    const appSg = new ec2.SecurityGroup(this, 'RailsSecurityGroup', {
      vpc,
      description:
        'Rails task accepts traffic only from ALB and has explicit egress allow-list',
      allowAllOutbound: false,
    });
    appSg.addIngressRule(albSg, ec2.Port.tcp(3000), 'Rails traffic from ALB only');

    const dbSg = new ec2.SecurityGroup(this, 'DatabaseSecurityGroup', {
      vpc,
      description: 'MySQL reachable only from Rails tasks',
      allowAllOutbound: false,
    });
    dbSg.addIngressRule(appSg, ec2.Port.tcp(3306), 'MySQL from Rails only');
    appSg.addEgressRule(dbSg, ec2.Port.tcp(3306), 'Rails to its MySQL database only');
    albSg.addEgressRule(appSg, ec2.Port.tcp(3000), 'ALB to Rails target port only');

    const endpointSg = new ec2.SecurityGroup(this, 'AwsEndpointSecurityGroup', {
      vpc,
      description:
        'Private AWS interface endpoints accept HTTPS only from Rails tasks',
      allowAllOutbound: false,
    });
    endpointSg.addIngressRule(
      appSg,
      ec2.Port.tcp(443),
      'Rails tasks to AWS private interface endpoints',
    );
    appSg.addEgressRule(
      endpointSg,
      ec2.Port.tcp(443),
      'Rails tasks to approved AWS interface endpoints only',
    );

    const interfaceEndpoints: Array<
      [string, ec2.IInterfaceVpcEndpointService]
    > = [
      ['EcrApiEndpoint', ec2.InterfaceVpcEndpointAwsService.ECR],
      ['EcrDockerEndpoint', ec2.InterfaceVpcEndpointAwsService.ECR_DOCKER],
      ['CloudWatchLogsEndpoint', ec2.InterfaceVpcEndpointAwsService.CLOUDWATCH_LOGS],
      ['SecretsManagerEndpoint', ec2.InterfaceVpcEndpointAwsService.SECRETS_MANAGER],
      ['CognitoIdpEndpoint', ec2.InterfaceVpcEndpointAwsService.COGNITO_IDP],
    ];

    // ECS Exec is disabled by default. Create the additional SSM Messages
    // endpoint only when an operator deliberately enables ECS Exec.
    if (enableEcsExec) {
      interfaceEndpoints.push([
        'SsmMessagesEndpoint',
        ec2.InterfaceVpcEndpointAwsService.SSM_MESSAGES,
      ]);
    }

    for (const [endpointId, service] of interfaceEndpoints) {
      vpc.addInterfaceEndpoint(endpointId, {
        service,
        privateDnsEnabled: true,
        securityGroups: [endpointSg],
        subnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      });
    }

    // Fargate pulls ECR image layers from an AWS-owned S3 bucket. Since the
    // application security group has no general internet egress, provide an
    // S3 gateway endpoint and allow HTTPS only to this region's S3 prefix list.
    const s3Endpoint = vpc.addGatewayEndpoint('S3GatewayEndpoint', {
      service: ec2.GatewayVpcEndpointAwsService.S3,
      subnets: [{ subnetType: ec2.SubnetType.PRIVATE_ISOLATED }],
    });
    appSg.addEgressRule(
      s3ManagedPrefixList,
      ec2.Port.tcp(443),
      'HTTPS to regional S3 endpoint for ECR image layers',
    );
    s3Endpoint.addToPolicy(
      new iam.PolicyStatement({
        principals: [new iam.AnyPrincipal()],
        actions: ['s3:GetObject'],
        resources: [
          `arn:${cdk.Aws.PARTITION}:s3:::prod-${region}-starport-layer-bucket/*`,
        ],
      }),
    );

    // ---------------------------------------------------------------------
    // Database: private, encrypted, retained, deletion protected
    // ---------------------------------------------------------------------
    const db = new rds.DatabaseInstance(this, 'Mysql', {
      // Fresh environments use the pinned MySQL 8.4 LTS patch. Existing 8.0
      // databases require a snapshot and a separately rehearsed major upgrade.
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.of('8.4.13', '8.4'),
      }),
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T4G,
        ec2.InstanceSize.SMALL,
      ),
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [dbSg],
      databaseName: 'ctf_arisksec',
      credentials: rds.Credentials.fromGeneratedSecret('ctfadmin', {
        secretName: 'ctf-arisksec/mysql-admin',
      }),
      allocatedStorage: 30,
      maxAllocatedStorage: 100,
      storageEncrypted: true,
      backupRetention: cdk.Duration.days(7),
      deleteAutomatedBackups: false,
      deletionProtection: true,
      multiAz: process.env.MULTI_AZ === 'true',
      publiclyAccessible: false,
      autoMinorVersionUpgrade: true,
      cloudwatchLogsExports: ['error', 'slowquery'],
      cloudwatchLogsRetention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // The application receives a schema-scoped DB account. The master secret
    // is exposed only to the one-shot bootstrap container, never to Rails.
    const dbAppPassword = new secrets.Secret(this, 'DatabaseApplicationPassword', {
      secretName: 'ctf-arisksec/mysql-app',
      generateSecretString: {
        passwordLength: 64,
        excludePunctuation: true,
      },
    });

    const dbMigrationPassword = new secrets.Secret(
      this,
      'DatabaseMigrationPassword',
      {
        secretName: 'ctf-arisksec/mysql-migrator',
        generateSecretString: {
          passwordLength: 64,
          excludePunctuation: true,
        },
      },
    );

    // Reserved private storage. The application task role has no S3 access.
    const bucket = new s3.Bucket(this, 'PrivateChallengeArtifacts', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      lifecycleRules: [
        { noncurrentVersionExpiration: cdk.Duration.days(90) },
      ],
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ---------------------------------------------------------------------
    // Application secrets
    // ---------------------------------------------------------------------
    const flagKey = new secrets.Secret(this, 'FlagHmacKey', {
      secretName: 'ctf-arisksec/flag-hmac-key',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    const certKey = new secrets.Secret(this, 'CertificateSigningKey', {
      secretName: 'ctf-arisksec/certificate-signing-key',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    const railsPrimary = new secrets.Secret(this, 'RailsEncryptionPrimary', {
      secretName: 'ctf-arisksec/rails-encryption-primary',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    const railsDeterministic = new secrets.Secret(this, 'RailsEncryptionDeterministic', {
      secretName: 'ctf-arisksec/rails-encryption-deterministic',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    const railsSalt = new secrets.Secret(this, 'RailsEncryptionSalt', {
      secretName: 'ctf-arisksec/rails-encryption-salt',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    const railsSecretBase = new secrets.Secret(this, 'RailsSecretBase', {
      secretName: 'ctf-arisksec/rails-secret-base',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    const invitePepper = new secrets.Secret(this, 'InvitePepper', {
      secretName: 'ctf-arisksec/invite-pepper',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });

    // ---------------------------------------------------------------------
    // ECS/Fargate Rails API
    // ---------------------------------------------------------------------
    const cluster = new ecs.Cluster(this, 'RailsCluster', {
      vpc,
      clusterName: 'ctf-arisksec-rails',
      containerInsights: true,
    });

    const task = new ecs.FargateTaskDefinition(this, 'RailsTask', {
      cpu: 512,
      memoryLimitMiB: 1024,
      runtimePlatform: {
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
        cpuArchitecture: ecs.CpuArchitecture.ARM64,
      },
    });

    const logGroup = new logs.LogGroup(this, 'RailsLogs', {
      logGroupName: '/ctf-arisksec/rails',
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const image = new ecrAssets.DockerImageAsset(this, 'RailsImage', {
      directory: path.join(__dirname, '../../api'),
      platform: ecrAssets.Platform.LINUX_ARM64,
    });
    const containerImage = ecs.ContainerImage.fromDockerImageAsset(image);

    const commonEnvironment = {
      RAILS_ENV: 'production',
      RAILS_LOG_TO_STDOUT: 'true',
      AWS_REGION: region,
      COGNITO_USER_POOL_ID: userPool.userPoolId,
      COGNITO_CLIENT_ID: client.userPoolClientId,
      FRONTEND_ORIGIN: frontendOrigin,
      PUBLIC_SITE_URL: frontendOrigin,
      API_PUBLIC_BASE: `https://${apiDomain}`,
      API_DOMAIN: apiDomain,
      WEBAUTHN_RP_ID: rpId,
      ISSUER_CONTACT_EMAIL: issuerContactEmail,
    };

    const dbBootstrapContainer = task.addContainer('DatabaseBootstrap', {
      image: containerImage,
      essential: false,
      cpu: 128,
      memoryLimitMiB: 256,
      logging: ecs.LogDrivers.awsLogs({
        logGroup,
        streamPrefix: 'db-bootstrap',
      }),
      environment: {
        ...commonEnvironment,
        DB_HOST: db.dbInstanceEndpointAddress,
        DB_PORT: '3306',
        DB_NAME: 'ctf_arisksec',
        DB_SSL_MODE: 'VERIFY_IDENTITY',
        RAILS_MAX_THREADS: '5',
      },
      secrets: {
        DB_PASSWORD: ecs.Secret.fromSecretsManager(dbAppPassword),
        DB_MIGRATOR_PASSWORD: ecs.Secret.fromSecretsManager(
          dbMigrationPassword,
        ),
        DB_MASTER_PASSWORD: ecs.Secret.fromSecretsManager(
          db.secret!,
          'password',
        ),
        AR_ENCRYPTION_PRIMARY_KEY: ecs.Secret.fromSecretsManager(railsPrimary),
        AR_ENCRYPTION_DETERMINISTIC_KEY:
          ecs.Secret.fromSecretsManager(railsDeterministic),
        AR_ENCRYPTION_SALT: ecs.Secret.fromSecretsManager(railsSalt),
        SECRET_KEY_BASE: ecs.Secret.fromSecretsManager(railsSecretBase),
      },
      command: ['bundle', 'exec', 'ruby', '/app/bin/bootstrap_db_user.rb'],
    });

    const container = task.addContainer('RailsApi', {
      image: containerImage,
      cpu: 384,
      memoryLimitMiB: 768,
      logging: ecs.LogDrivers.awsLogs({
        logGroup,
        streamPrefix: 'rails',
      }),
      environment: {
        ...commonEnvironment,
        RAILS_SERVE_STATIC_FILES: 'false',
        DB_HOST: db.dbInstanceEndpointAddress,
        DB_PORT: '3306',
        DB_NAME: 'ctf_arisksec',
        DB_USERNAME: 'ctf_app',
        DB_SSL_MODE: 'VERIFY_IDENTITY',
        RAILS_MAX_THREADS: '5',
        WEB_CONCURRENCY: '2',
      },
      secrets: {
        DB_PASSWORD: ecs.Secret.fromSecretsManager(dbAppPassword),
        FLAG_HMAC_KEY: ecs.Secret.fromSecretsManager(flagKey),
        CERTIFICATE_SIGNING_KEY: ecs.Secret.fromSecretsManager(certKey),
        AR_ENCRYPTION_PRIMARY_KEY: ecs.Secret.fromSecretsManager(railsPrimary),
        AR_ENCRYPTION_DETERMINISTIC_KEY:
          ecs.Secret.fromSecretsManager(railsDeterministic),
        AR_ENCRYPTION_SALT: ecs.Secret.fromSecretsManager(railsSalt),
        INVITE_CODE_PEPPER: ecs.Secret.fromSecretsManager(invitePepper),
        SECRET_KEY_BASE: ecs.Secret.fromSecretsManager(railsSecretBase),
      },
    });

    container.addContainerDependencies({
      container: dbBootstrapContainer,
      condition: ecs.ContainerDependencyCondition.SUCCESS,
    });
    container.addPortMappings({
      containerPort: 3000,
      protocol: ecs.Protocol.TCP,
    });

    const service = new ecs.FargateService(this, 'RailsService', {
      cluster,
      taskDefinition: task,
      desiredCount: desiredTaskCount,
      assignPublicIp: false,
      enableExecuteCommand: enableEcsExec,
      securityGroups: [appSg],
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      circuitBreaker: { rollback: true },
      minHealthyPercent: 50,
      maxHealthyPercent: 200,
    });

    if (enableEcsExec) {
      task.taskRole.addToPrincipalPolicy(
        new iam.PolicyStatement({
          actions: [
            'ssmmessages:CreateControlChannel',
            'ssmmessages:CreateDataChannel',
            'ssmmessages:OpenControlChannel',
            'ssmmessages:OpenDataChannel',
          ],
          resources: ['*'],
        }),
      );
    }

    // Only the bootstrap container receives the RDS master password. The
    // application task role has no Secrets Manager or application-bucket grant.
    // Cognito permissions are scoped to the imported existing User Pool.
    // IMPORTANT: ECS task roles are shared by every container in a task. The
    // DatabaseBootstrap sidecar therefore also has these limited Cognito
    // read/global-sign-out permissions. For stricter per-container isolation,
    // move bootstrap into a separate one-shot task definition with its own role.
    const userPoolArn = stack.formatArn({
      service: 'cognito-idp',
      resource: 'userpool',
      resourceName: userPool.userPoolId,
      arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
    });

    task.taskRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: [
          'cognito-idp:AdminGetUser',
          'cognito-idp:AdminListGroupsForUser',
          'cognito-idp:AdminUserGlobalSignOut',
        ],
        resources: [userPoolArn],
      }),
    );

    // ---------------------------------------------------------------------
    // Public ALB + HTTPS + WAF
    // ---------------------------------------------------------------------
    const alb = new elbv2.ApplicationLoadBalancer(this, 'ApiLoadBalancer', {
      vpc,
      internetFacing: true,
      securityGroup: albSg,
      loadBalancerName: 'ctf-arisksec-api',
      deletionProtection: true,
      idleTimeout: cdk.Duration.seconds(30),
      dropInvalidHeaderFields: true,
      http2Enabled: true,
    });

    const certificate = acm.Certificate.fromCertificateArn(
      this,
      'ApiCertificate',
      certificateArn,
    );

    const listener = alb.addListener('HttpsListener', {
      port: 443,
      certificates: [certificate],
      sslPolicy: elbv2.SslPolicy.RECOMMENDED_TLS,
      open: false,
    });

    listener.addTargets('RailsTargets', {
      port: 3000,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [service],
      healthCheck: {
        path: '/up',
        healthyHttpCodes: '200',
        interval: cdk.Duration.seconds(30),
        timeout: cdk.Duration.seconds(5),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3,
      },
    });

    alb
      .addListener('HttpRedirect', { port: 80, open: false })
      .addAction('RedirectToHttps', {
        action: elbv2.ListenerAction.redirect({
          protocol: 'HTTPS',
          port: '443',
          permanent: true,
        }),
      });

    const webAcl = new wafv2.CfnWebACL(this, 'ApiWebAcl', {
      name: 'ctf-arisksec-api-waf',
      scope: 'REGIONAL',
      defaultAction: { allow: {} },
      visibilityConfig: {
        cloudWatchMetricsEnabled: true,
        metricName: 'CtfArisksecWaf',
        sampledRequestsEnabled: true,
      },
      rules: [
        {
          name: 'AWSManagedCommon',
          priority: 10,
          overrideAction: { none: {} },
          statement: {
            managedRuleGroupStatement: {
              vendorName: 'AWS',
              name: 'AWSManagedRulesCommonRuleSet',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: 'CommonRules',
            sampledRequestsEnabled: true,
          },
        },
        {
          name: 'AWSManagedKnownBadInputs',
          priority: 20,
          overrideAction: { none: {} },
          statement: {
            managedRuleGroupStatement: {
              vendorName: 'AWS',
              name: 'AWSManagedRulesKnownBadInputsRuleSet',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: 'BadInputs',
            sampledRequestsEnabled: true,
          },
        },
        {
          name: 'AWSManagedSQLi',
          priority: 30,
          overrideAction: { none: {} },
          statement: {
            managedRuleGroupStatement: {
              vendorName: 'AWS',
              name: 'AWSManagedRulesSQLiRuleSet',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: 'SQLiRules',
            sampledRequestsEnabled: true,
          },
        },
        {
          name: 'AWSManagedIpReputation',
          priority: 40,
          overrideAction: { none: {} },
          statement: {
            managedRuleGroupStatement: {
              vendorName: 'AWS',
              name: 'AWSManagedRulesAmazonIpReputationList',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: 'IpReputation',
            sampledRequestsEnabled: true,
          },
        },
        {
          name: 'RateLimitPerIp',
          priority: 50,
          action: { block: {} },
          statement: {
            rateBasedStatement: {
              aggregateKeyType: 'IP',
              limit: 1200,
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: 'RateLimit',
            sampledRequestsEnabled: true,
          },
        },
      ],
    });

    new wafv2.CfnWebACLAssociation(this, 'ApiWafAssociation', {
      resourceArn: alb.loadBalancerArn,
      webAclArn: webAcl.attrArn,
    });

    // ---------------------------------------------------------------------
    // Stack outputs
    // ---------------------------------------------------------------------
    new cdk.CfnOutput(this, 'ApiLoadBalancerDnsName', {
      value: alb.loadBalancerDnsName,
    });
    new cdk.CfnOutput(this, 'ApiCustomDomain', {
      value: `https://${apiDomain}`,
    });
    new cdk.CfnOutput(this, 'FrontendOrigin', {
      value: frontendOrigin,
    });
    new cdk.CfnOutput(this, 'CognitoUserPoolId', {
      value: userPool.userPoolId,
    });
    new cdk.CfnOutput(this, 'CognitoWebClientId', {
      value: client.userPoolClientId,
    });
    new cdk.CfnOutput(this, 'AdminGroupName', {
      value: adminGroupName,
      description:
        'Existing Cognito group name; this stack does not create or modify the group.',
    });
    new cdk.CfnOutput(this, 'CognitoIntegration', {
      value: 'Existing User Pool and public App Client imported; verify TOTP and group membership in Cognito.',
    });
    new cdk.CfnOutput(this, 'DatabaseEndpoint', {
      value: db.dbInstanceEndpointAddress,
    });
    new cdk.CfnOutput(this, 'ChallengeAssetsBucket', {
      value: bucket.bucketName,
    });
    new cdk.CfnOutput(this, 'EcsClusterName', {
      value: cluster.clusterName,
    });
    new cdk.CfnOutput(this, 'EcsServiceName', {
      value: service.serviceName,
    });
  }
}
