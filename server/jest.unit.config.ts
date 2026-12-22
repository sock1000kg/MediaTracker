import type { Config } from '@jest/types'

const config: Config.InitialOptions = {
    testEnvironment: 'node',
    moduleFileExtensions: ['js', 'mjs'],
    setupFilesAfterEnv: ['./dist/tests/jest.unit.setup.js'],
    testMatch: [
        '<rootDir>/dist/tests/unit/**/*.test.js',
        '<rootDir>/dist/tests/providers/**/*.test.js',
    ],
    testPathIgnorePatterns: [
        '/node_modules/',
        '<rootDir>/dist/tests/providers/byoKeysOnly\\.test\\.js$',
    ],
    transform: {},
    moduleNameMapper: {
        '^@/(.*)\\.js$': '<rootDir>/dist/$1.js',
    },
}

export default config
