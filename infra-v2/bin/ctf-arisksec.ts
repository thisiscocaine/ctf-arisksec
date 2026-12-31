#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { CtfArisksecStack } from '../lib/ctf-arisksec-stack';
const app = new cdk.App();
new CtfArisksecStack(app, 'CtfArisksecV2Stack', { env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION || process.env.AWS_REGION || 'us-west-2' }, description: 'CTF-arisksec v2 — Cognito, Rails GraphQL, MySQL and protected challenge assets.' });
