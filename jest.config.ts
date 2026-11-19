import type { Config } from 'jest';

const config: Config = {
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],
  modulePathIgnorePatterns: [
    '<rootDir>/.claude/',
    '<rootDir>/.git/',
    '<rootDir>/.next/',
    '<rootDir>/coverage/',
    '<rootDir>/playwright-report/',
    '<rootDir>/test-results/',
  ],
  testPathIgnorePatterns: [
    '<rootDir>/.claude/',
    '<rootDir>/.git/',
    '<rootDir>/.next/',
    '<rootDir>/coverage/',
    '<rootDir>/playwright-report/',
    '<rootDir>/test-results/',
  ],
  watchPathIgnorePatterns: [
    '<rootDir>/.claude/',
    '<rootDir>/.git/',
    '<rootDir>/.next/',
    '<rootDir>/coverage/',
    '<rootDir>/playwright-report/',
    '<rootDir>/test-results/',
  ],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: [
    'src/lib/**/*.ts',
    'src/components/**/*.tsx',
    'src/components/**/*.ts',
    'src/app/api/**/*.ts',
    '!src/app/api/**/route.ts',
    '!src/components/AnimatedStitchPreview.tsx',
    '!src/components/stitch-preview/index.tsx',
    '!src/lib/processing/index.ts',
    '!src/types/**',
  ],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
  projects: [
    {
      displayName: 'server',
      roots: ['<rootDir>/src'],
      testEnvironment: 'node',
      testMatch: [
        '<rootDir>/src/__tests__/lib/**/*.test.ts',
        '<rootDir>/src/__tests__/api/**/*.test.ts',
        '<rootDir>/src/__tests__/fixtures/**/*.test.ts',
        '<rootDir>/src/__tests__/components/**/*.test.ts',
      ],
      moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
      },
      transform: {
        '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.json' }],
      },
    },
    {
      displayName: 'client',
      roots: ['<rootDir>/src'],
      testEnvironment: 'jsdom',
      testMatch: [
        '<rootDir>/src/__tests__/components/**/*.test.tsx',
      ],
      moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
      },
      transform: {
        '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.json' }],
      },
    },
  ],
};

export default config;
