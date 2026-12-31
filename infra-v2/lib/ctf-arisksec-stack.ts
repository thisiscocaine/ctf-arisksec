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

export class CtfArisksecStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    const region = cdk.Stack.of(this).region;
    const frontendOrigin = process.env.FRONTEND_ORIGIN || 'https://www.sagarpanthi.com.np';
    const apiDomain = process.env.API_DOMAIN || 'api.sagarpanthi.com.np';
    const certificateArn = process.env.API_CERTIFICATE_ARN;
    if (!certificateArn) throw new Error('Set API_CERTIFICATE_ARN to an ACM certificate in this stack region.');
    if (region !== 'us-west-2' && !process.env.ALLOW_NON_OREGON_REGION) throw new Error('This project is configured for the current CTF-arisksec AWS region us-west-2. Set ALLOW_NON_OREGON_REGION=true to override deliberately.');

    const vpc = new ec2.Vpc(this, 'CtfVpc', { maxAzs: 2, natGateways: 1, subnetConfiguration: [
      { name: 'public', subnetType: ec2.SubnetType.PUBLIC },
      { name: 'application', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      { name: 'database', subnetType: ec2.SubnetType.PRIVATE_ISOLATED }
    ]});
    const albSg = new ec2.SecurityGroup(this, 'AlbSecurityGroup', { vpc, description: 'Public HTTPS entry point; outbound only to Rails tasks', allowAllOutbound: false });
    albSg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'HTTPS');
    albSg.addIngressRule(ec2.Peer.anyIpv6(), ec2.Port.tcp(443), 'HTTPS IPv6');
    albSg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'HTTP redirect only');
    albSg.addIngressRule(ec2.Peer.anyIpv6(), ec2.Port.tcp(80), 'HTTP redirect only IPv6');
    const appSg = new ec2.SecurityGroup(this, 'RailsSecurityGroup', { vpc, description: 'Rails task accepts traffic only from ALB and has explicit egress allow-list', allowAllOutbound: false });
    appSg.addIngressRule(albSg, ec2.Port.tcp(3000), 'Rails traffic from ALB only');
    const dbSg = new ec2.SecurityGroup(this, 'DatabaseSecurityGroup', { vpc, description: 'MySQL reachable only from Rails tasks', allowAllOutbound: false });
    dbSg.addIngressRule(appSg, ec2.Port.tcp(3306), 'MySQL from Rails only');
    appSg.addEgressRule(dbSg, ec2.Port.tcp(3306), 'Rails to its MySQL database only');
    albSg.addEgressRule(appSg, ec2.Port.tcp(3000), 'ALB to Rails target port only');

    const endpointSg = new ec2.SecurityGroup(this, 'AwsEndpointSecurityGroup', {
      vpc, description: 'Private AWS interface endpoints accept HTTPS only from Rails tasks', allowAllOutbound: false
    });
    endpointSg.addIngressRule(appSg, ec2.Port.tcp(443), 'Rails tasks to AWS private endpoints');
    appSg.addEgressRule(endpointSg, ec2.Port.tcp(443), 'Rails tasks to approved AWS interface endpoints only');
    const interfaceEndpoints: Array<[string, ec2.IInterfaceVpcEndpointService]> = [
      ['EcrApiEndpoint', ec2.InterfaceVpcEndpointAwsService.ECR],
      ['EcrDockerEndpoint', ec2.InterfaceVpcEndpointAwsService.ECR_DOCKER],
      ['CloudWatchLogsEndpoint', ec2.InterfaceVpcEndpointAwsService.CLOUDWATCH_LOGS],
      ['SecretsManagerEndpoint', ec2.InterfaceVpcEndpointAwsService.SECRETS_MANAGER],
      ['CognitoIdpEndpoint', ec2.InterfaceVpcEndpointAwsService.COGNITO_IDP],
      ['SsmMessagesEndpoint', ec2.InterfaceVpcEndpointAwsService.SSM_MESSAGES]
    ];
    for (const [endpointId, service] of interfaceEndpoints) {
      vpc.addInterfaceEndpoint(endpointId, {
        service, privateDnsEnabled: true, securityGroups: [endpointSg],
        subnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS }
      });
    }

    // The private S3 bucket below is reserved for a future artifact-storage integration.
    // No application code or task role currently accesses S3, so Rails has no S3 egress.

    const userPool = new cognito.UserPool(this, 'CompetitorIdentity', {
      userPoolName: 'ctf-arisksec-competitors', selfSignUpEnabled: true,
      signInAliases: { email: true }, signInCaseSensitive: false,
      standardAttributes: { email: { required: true, mutable: true } },
      customAttributes: { handle: new cognito.StringAttribute({ mutable: false }) },
      autoVerify: { email: true }, accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      passwordPolicy: { minLength: 15, requireDigits: true, requireLowercase: true, requireUppercase: true, requireSymbols: true, tempPasswordValidity: cdk.Duration.days(1) },
      mfa: cognito.Mfa.OPTIONAL, mfaSecondFactor: { sms: false, otp: true },
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      removalPolicy: cdk.RemovalPolicy.RETAIN
    });
    const client = userPool.addClient('CompetitorWebClient', {
      authFlows: { userSrp: true, refreshToken: true },
      preventUserExistenceErrors: true, enableTokenRevocation: true,
      accessTokenValidity: cdk.Duration.minutes(10), idTokenValidity: cdk.Duration.minutes(10),
      refreshTokenValidity: cdk.Duration.hours(2),
      authSessionValidity: cdk.Duration.minutes(3)
    });
    const admins = new cognito.CfnUserPoolGroup(this, 'PlatformAdmins', { userPoolId: userPool.userPoolId, groupName: 'platform-admins', description: 'CTF-arisksec competition administrators' });

    const db = new rds.DatabaseInstance(this, 'Mysql', {
      // Fresh environments use the current RDS MySQL 8.4 LTS patch. Existing 8.0 databases
      // require an explicit snapshot + tested major-version migration; never assume this is in-place safe.
      engine: rds.DatabaseInstanceEngine.mysql({ version: rds.MysqlEngineVersion.of('8.4.13', '8.4') }),
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.SMALL),
      vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED }, securityGroups: [dbSg],
      databaseName: 'ctf_arisksec', credentials: rds.Credentials.fromGeneratedSecret('ctfadmin', { secretName: 'ctf-arisksec/mysql-admin' }),
      allocatedStorage: 30, maxAllocatedStorage: 100, storageEncrypted: true,
      backupRetention: cdk.Duration.days(7), deleteAutomatedBackups: false,
      deletionProtection: true, multiAz: process.env.MULTI_AZ === 'true',
      publiclyAccessible: false, autoMinorVersionUpgrade: true,
      cloudwatchLogsExports: ['error','slowquery'], cloudwatchLogsRetention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.RETAIN
    });

    // The application receives only a schema-scoped DB account for normal work.
    // The master password is mapped only to a separate one-shot ECS container.
    // Rails receives only the schema-scoped account after bootstrap succeeds.
    const dbAppPassword = new secrets.Secret(this, 'DatabaseApplicationPassword', {
      secretName: 'ctf-arisksec/mysql-app',
      generateSecretString: { passwordLength: 64, excludePunctuation: true }
    });
    const dbMigrationPassword = new secrets.Secret(this, 'DatabaseMigrationPassword', {
      secretName: 'ctf-arisksec/mysql-migrator',
      generateSecretString: { passwordLength: 64, excludePunctuation: true }
    });

    const bucket = new s3.Bucket(this, 'PrivateChallengeArtifacts', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true, versioned: true, objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      lifecycleRules: [{ noncurrentVersionExpiration: cdk.Duration.days(90) }], removalPolicy: cdk.RemovalPolicy.RETAIN
    });

    const flagKey = new secrets.Secret(this, 'FlagHmacKey', { secretName: 'ctf-arisksec/flag-hmac-key', generateSecretString: { passwordLength: 64, excludePunctuation: true } });
    const certKey = new secrets.Secret(this, 'CertificateSigningKey', { secretName: 'ctf-arisksec/certificate-signing-key', generateSecretString: { passwordLength: 64, excludePunctuation: true } });
    const railsPrimary = new secrets.Secret(this, 'RailsEncryptionPrimary', { secretName: 'ctf-arisksec/rails-encryption-primary', generateSecretString: { passwordLength: 64, excludePunctuation: true } });
    const railsDeterministic = new secrets.Secret(this, 'RailsEncryptionDeterministic', { secretName: 'ctf-arisksec/rails-encryption-deterministic', generateSecretString: { passwordLength: 64, excludePunctuation: true } });
    const railsSalt = new secrets.Secret(this, 'RailsEncryptionSalt', { secretName: 'ctf-arisksec/rails-encryption-salt', generateSecretString: { passwordLength: 64, excludePunctuation: true } });
    const railsSecretBase = new secrets.Secret(this, 'RailsSecretBase', { secretName: 'ctf-arisksec/rails-secret-base', generateSecretString: { passwordLength: 64, excludePunctuation: true } });
    const invitePepper = new secrets.Secret(this, 'InvitePepper', { secretName: 'ctf-arisksec/invite-pepper', generateSecretString: { passwordLength: 64, excludePunctuation: true } });

    const cluster = new ecs.Cluster(this, 'RailsCluster', { vpc, clusterName: 'ctf-arisksec-rails', containerInsights: true });
    const task = new ecs.FargateTaskDefinition(this, 'RailsTask', { cpu: 512, memoryLimitMiB: 1024, runtimePlatform: { operatingSystemFamily: ecs.OperatingSystemFamily.LINUX, cpuArchitecture: ecs.CpuArchitecture.ARM64 } });
    const logGroup = new logs.LogGroup(this, 'RailsLogs', { logGroupName: '/ctf-arisksec/rails', retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.RETAIN });
    const image = new ecrAssets.DockerImageAsset(this, 'RailsImage', { directory: path.join(__dirname, '../../api'), platform: ecrAssets.Platform.LINUX_ARM64 });
    const containerImage = ecs.ContainerImage.fromDockerImageAsset(image);
    const dbBootstrapContainer = task.addContainer('DatabaseBootstrap', {
      image: containerImage,
      essential: false,
      cpu: 128,
      memoryLimitMiB: 256,
      logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: 'db-bootstrap' }),
      environment: {
        RAILS_ENV: 'production', RAILS_LOG_TO_STDOUT: 'true',
        AWS_REGION: region, COGNITO_USER_POOL_ID: userPool.userPoolId, COGNITO_CLIENT_ID: client.userPoolClientId,
        FRONTEND_ORIGIN: frontendOrigin, PUBLIC_SITE_URL: frontendOrigin, API_PUBLIC_BASE: `https://${apiDomain}`, API_DOMAIN: apiDomain,
        WEBAUTHN_RP_ID: process.env.WEBAUTHN_RP_ID || new URL(frontendOrigin).hostname.replace(/^www\./, ''),
        DB_HOST: db.dbInstanceEndpointAddress, DB_PORT: '3306', DB_NAME: 'ctf_arisksec',
        DB_SSL_MODE: 'VERIFY_IDENTITY', RAILS_MAX_THREADS: '5',
        ISSUER_CONTACT_EMAIL: process.env.ISSUER_CONTACT_EMAIL || 'security@sagarpanthi.com.np'
      },
      secrets: {
        DB_PASSWORD: ecs.Secret.fromSecretsManager(dbAppPassword),
        DB_MIGRATOR_PASSWORD: ecs.Secret.fromSecretsManager(dbMigrationPassword),
        DB_MASTER_PASSWORD: ecs.Secret.fromSecretsManager(db.secret!, 'password'),
        AR_ENCRYPTION_PRIMARY_KEY: ecs.Secret.fromSecretsManager(railsPrimary),
        AR_ENCRYPTION_DETERMINISTIC_KEY: ecs.Secret.fromSecretsManager(railsDeterministic),
        AR_ENCRYPTION_SALT: ecs.Secret.fromSecretsManager(railsSalt),
        SECRET_KEY_BASE: ecs.Secret.fromSecretsManager(railsSecretBase)
      },
      command: ['bundle', 'exec', 'ruby', '/app/bin/bootstrap_db_user.rb']
    });
    const container = task.addContainer('RailsApi', {
      image: containerImage,
      cpu: 384,
      memoryLimitMiB: 768,
      logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: 'rails' }),
      environment: {
        RAILS_ENV: 'production', RAILS_LOG_TO_STDOUT: 'true', RAILS_SERVE_STATIC_FILES: 'false',
        AWS_REGION: region, COGNITO_USER_POOL_ID: userPool.userPoolId, COGNITO_CLIENT_ID: client.userPoolClientId,
        FRONTEND_ORIGIN: frontendOrigin, PUBLIC_SITE_URL: frontendOrigin, API_PUBLIC_BASE: `https://${apiDomain}`, API_DOMAIN: apiDomain, WEBAUTHN_RP_ID: process.env.WEBAUTHN_RP_ID || new URL(frontendOrigin).hostname.replace(/^www\./, ''),
        DB_HOST: db.dbInstanceEndpointAddress, DB_PORT: '3306', DB_NAME: 'ctf_arisksec', DB_USERNAME: 'ctf_app',
        DB_SSL_MODE: 'VERIFY_IDENTITY',
        RAILS_MAX_THREADS: '5', WEB_CONCURRENCY: '2',
        ISSUER_CONTACT_EMAIL: process.env.ISSUER_CONTACT_EMAIL || 'security@sagarpanthi.com.np'
      },
      secrets: {
        DB_PASSWORD: ecs.Secret.fromSecretsManager(dbAppPassword),
        FLAG_HMAC_KEY: ecs.Secret.fromSecretsManager(flagKey), CERTIFICATE_SIGNING_KEY: ecs.Secret.fromSecretsManager(certKey),
        AR_ENCRYPTION_PRIMARY_KEY: ecs.Secret.fromSecretsManager(railsPrimary),
        AR_ENCRYPTION_DETERMINISTIC_KEY: ecs.Secret.fromSecretsManager(railsDeterministic),
        AR_ENCRYPTION_SALT: ecs.Secret.fromSecretsManager(railsSalt), INVITE_CODE_PEPPER: ecs.Secret.fromSecretsManager(invitePepper),
        SECRET_KEY_BASE: ecs.Secret.fromSecretsManager(railsSecretBase)
      }
    });
    container.addContainerDependencies({ container: dbBootstrapContainer, condition: ecs.ContainerDependencyCondition.SUCCESS });
    container.addPortMappings({ containerPort: 3000, protocol: ecs.Protocol.TCP });
    const enableEcsExec = process.env.ENABLE_ECS_EXEC === 'true';
    const service = new ecs.FargateService(this, 'RailsService', {
      cluster, taskDefinition: task, desiredCount: Number(process.env.API_TASK_COUNT || 2), assignPublicIp: false, enableExecuteCommand: enableEcsExec,
      securityGroups: [appSg], vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      circuitBreaker: { rollback: true }, minHealthyPercent: 50, maxHealthyPercent: 200
    });
    if (enableEcsExec) {
      task.taskRole.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['ssmmessages:CreateControlChannel','ssmmessages:CreateDataChannel','ssmmessages:OpenControlChannel','ssmmessages:OpenDataChannel'], resources: ['*'] }));
    }
    // Only the short-lived, non-essential bootstrap container receives the RDS
    // master secret. Rails starts only after successful bootstrap and never sees it.
    // The task role has no Secrets Manager/S3 grants; ECS execution role injects secrets.
    // Password recovery is brokered by Rails. Only the post-reset global sign-out
    // operation needs an IAM-authorized Cognito admin API permission.
    task.taskRole.addToPrincipalPolicy(new iam.PolicyStatement({
      actions: ['cognito-idp:AdminGetUser', 'cognito-idp:AdminListGroupsForUser', 'cognito-idp:AdminUserGlobalSignOut'],
      resources: [this.formatArn({ service: 'cognito-idp', resource: 'userpool', resourceName: userPool.userPoolId })]
    }));

    const alb = new elbv2.ApplicationLoadBalancer(this, 'ApiLoadBalancer', { vpc, internetFacing: true, securityGroup: albSg, loadBalancerName: 'ctf-arisksec-api', deletionProtection: true, idleTimeout: cdk.Duration.seconds(30) });
    const certificate = acm.Certificate.fromCertificateArn(this, 'ApiCertificate', certificateArn);
    const listener = alb.addListener('HttpsListener', { port: 443, certificates: [certificate], sslPolicy: elbv2.SslPolicy.RECOMMENDED_TLS, open: false });
    listener.addTargets('RailsTargets', { port: 3000, protocol: elbv2.ApplicationProtocol.HTTP, targets: [service], healthCheck: { path: '/up', healthyHttpCodes: '200', interval: cdk.Duration.seconds(30), timeout: cdk.Duration.seconds(5), healthyThresholdCount: 2, unhealthyThresholdCount: 3 } });
    alb.addListener('HttpRedirect', { port: 80, open: false }).addAction('RedirectToHttps', { action: elbv2.ListenerAction.redirect({ protocol: 'HTTPS', port: '443', permanent: true }) });

    const webAcl = new wafv2.CfnWebACL(this, 'ApiWebAcl', {
      name: 'ctf-arisksec-api-waf', scope: 'REGIONAL', defaultAction: { allow: {} },
      visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'CtfArisksecWaf', sampledRequestsEnabled: true },
      rules: [
        { name: 'AWSManagedCommon', priority: 10, overrideAction: { none: {} }, statement: { managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesCommonRuleSet' } }, visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'CommonRules', sampledRequestsEnabled: true } },
        { name: 'AWSManagedKnownBadInputs', priority: 20, overrideAction: { none: {} }, statement: { managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesKnownBadInputsRuleSet' } }, visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'BadInputs', sampledRequestsEnabled: true } },
        { name: 'AWSManagedSQLi', priority: 30, overrideAction: { none: {} }, statement: { managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesSQLiRuleSet' } }, visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'SQLiRules', sampledRequestsEnabled: true } },
        { name: 'AWSManagedIpReputation', priority: 40, overrideAction: { none: {} }, statement: { managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesAmazonIpReputationList' } }, visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'IpReputation', sampledRequestsEnabled: true } },
        { name: 'RateLimitPerIp', priority: 50, action: { block: {} }, statement: { rateBasedStatement: { aggregateKeyType: 'IP', limit: 1200 } }, visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'RateLimit', sampledRequestsEnabled: true } }
      ]
    });
    new wafv2.CfnWebACLAssociation(this, 'ApiWafAssociation', { resourceArn: alb.loadBalancerArn, webAclArn: webAcl.attrArn });

    new cdk.CfnOutput(this, 'ApiLoadBalancerDnsName', { value: alb.loadBalancerDnsName });
    new cdk.CfnOutput(this, 'ApiCustomDomain', { value: `https://${apiDomain}` });
    new cdk.CfnOutput(this, 'FrontendOrigin', { value: frontendOrigin });
    new cdk.CfnOutput(this, 'CognitoUserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'CognitoWebClientId', { value: client.userPoolClientId });
    new cdk.CfnOutput(this, 'DatabaseEndpoint', { value: db.dbInstanceEndpointAddress });
    new cdk.CfnOutput(this, 'ChallengeAssetsBucket', { value: bucket.bucketName });
    new cdk.CfnOutput(this, 'EcsClusterName', { value: cluster.clusterName });
    new cdk.CfnOutput(this, 'EcsServiceName', { value: service.serviceName });
    new cdk.CfnOutput(this, 'AdminGroupName', { value: admins.groupName });
    new cdk.CfnOutput(this, 'CognitoPlan', { value: 'ESSENTIALS — TOTP MFA; app-managed WebAuthn passkeys on Rails API' });
  }
}
