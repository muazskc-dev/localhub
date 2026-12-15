/**
 * FrameworkDetector Service
 *
 * Automatically detects project framework from configuration files.
 */

const fs = require('fs').promises;
const path = require('path');

class FrameworkDetector {
    constructor() {
        // Framework detection rules
        this.rules = [
            {
                name: 'Next.js',
                patterns: ['next.config.js', 'next.config.mjs', 'next.config.ts'],
                keywords: ['next'],
                packageDependencies: ['next'],
                defaultPort: 3000,
                command: 'npm run dev'
            },
            {
                name: 'React',
                patterns: ['vite.config.js', 'vite.config.ts', 'vite.config.mjs'],
                keywords: ['react', 'vite'],
                packageDependencies: ['react', 'vite'],
                defaultPort: 5173,
                command: 'npm run dev'
            },
            {
                name: 'React (CRA)',
                patterns: ['package.json'],
                keywords: ['react-scripts'],
                packageDependencies: ['react-scripts'],
                defaultPort: 3000,
                command: 'npm start',
                // Only match if react-scripts is explicitly in dependencies
                requireDependency: 'react-scripts'
            },
            {
                name: 'Vue',
                patterns: ['vue.config.js'],
                keywords: ['@vue/cli-service'],
                packageDependencies: ['@vue/cli-service'],
                defaultPort: 8080,
                command: 'npm run serve'
            },
            {
                name: 'Vite',
                patterns: ['vite.config.js', 'vite.config.ts'],
                keywords: ['vite'],
                packageDependencies: ['vite'],
                defaultPort: 5173,
                command: 'npm run dev'
            },
            {
                name: 'Svelte',
                patterns: ['svelte.config.js', 'svelte.config.ts', 'vite.config.js'],
                keywords: ['svelte', '@sveltejs/vite-plugin-svelte'],
                packageDependencies: ['svelte', '@sveltejs/vite-plugin-svelte'],
                defaultPort: 5173,
                command: 'npm run dev'
            },
            {
                name: 'Angular',
                patterns: ['angular.json'],
                keywords: ['@angular/core'],
                packageDependencies: ['@angular/core'],
                defaultPort: 4200,
                command: 'npm start'
            },
            {
                name: 'Nuxt',
                patterns: ['nuxt.config.ts', 'nuxt.config.js'],
                keywords: ['nuxt'],
                packageDependencies: ['nuxt'],
                defaultPort: 3000,
                command: 'npm run dev'
            },
            {
                name: 'Remix',
                patterns: ['remix.config.js'],
                keywords: ['@remix-run/react'],
                packageDependencies: ['@remix-run/react'],
                defaultPort: 3000,
                command: 'npm run dev'
            },
            {
                name: 'Flutter',
                patterns: ['pubspec.yaml'],
                keywords: ['flutter'],
                files: ['pubspec.yaml'],
                defaultPort: 8080,
                command: 'flutter run -d chrome'
            },
            {
                name: 'Node.js (Express)',
                patterns: ['package.json'],
                keywords: ['express'],
                packageDependencies: ['express'],
                defaultPort: 3000,
                command: 'npm start'
            },
            {
                name: 'Node.js (Fastify)',
                patterns: ['package.json'],
                keywords: ['fastify'],
                packageDependencies: ['fastify'],
                defaultPort: 3000,
                command: 'npm start'
            },
            {
                name: 'Node.js (NestJS)',
                patterns: ['package.json'],
                keywords: ['@nestjs/core'],
                packageDependencies: ['@nestjs/core'],
                defaultPort: 3000,
                command: 'npm run start:dev'
            },
            {
                name: 'Deno',
                patterns: ['deno.json', 'deno.jsonc'],
                keywords: ['deno'],
                defaultPort: 8000,
                command: 'deno task dev'
            },
            {
                name: 'Bun',
                patterns: ['package.json'],
                keywords: ['bun'],
                defaultPort: 3000,
                command: 'bun run dev'
            },
            {
                name: 'Astro',
                patterns: ['astro.config.mjs', 'astro.config.js', 'astro.config.ts'],
                keywords: ['astro'],
                packageDependencies: ['astro'],
                defaultPort: 4321,
                command: 'npm run dev'
            },
            {
                name: 'Laravel',
                patterns: ['artisan'],
                keywords: ['laravel', 'illuminate'],
                defaultPort: 8000,
                command: 'php artisan serve'
            },
            {
                name: 'Django',
                patterns: ['manage.py'],
                keywords: ['django'],
                defaultPort: 8000,
                command: 'python manage.py runserver'
            },
            {
                name: 'FastAPI',
                patterns: ['main.py', 'app.py'],
                keywords: ['fastapi', 'uvicorn'],
                defaultPort: 8000,
                command: 'uvicorn main:app --reload'
            },
            {
                name: 'Spring Boot',
                patterns: ['pom.xml', 'build.gradle', 'build.gradle.kts'],
                keywords: ['spring-boot'],
                defaultPort: 8080,
                command: './mvnw spring-boot:run'
            },
            {
                name: 'Rust (Actix)',
                patterns: ['Cargo.toml'],
                keywords: ['actix-web'],
                defaultPort: 8080,
                command: 'cargo run'
            },
            {
                name: 'Go (Gin)',
                patterns: ['go.mod'],
                keywords: ['gin-gonic'],
                defaultPort: 8080,
                command: 'go run .'
            },
            {
                name: 'Ruby on Rails',
                patterns: ['Gemfile', 'config.ru'],
                keywords: ['rails'],
                defaultPort: 3000,
                command: 'rails server'
            },
            {
                name: '.NET Core',
                patterns: ['*.csproj', '*.fsproj'],
                keywords: [],
                defaultPort: 5000,
                command: 'dotnet run'
            }
        ];
    }

    /**
     * Detect framework from project path
     * @param {string} projectPath - Absolute path to project
     * @returns {Promise<Object>} Detection result
     */
    async detect(projectPath) {
        const result = {
            framework: 'Unknown',
            confidence: 0,
            defaultPort: 3000,
            command: 'npm start',
            metadata: {}
        };

        try {
            // Check package.json first
            const packagePath = path.join(projectPath, 'package.json');
            let packageJson = null;

            try {
                const content = await fs.readFile(packagePath, 'utf-8');
                packageJson = JSON.parse(content);
            } catch {
                // No package.json
            }

            // Try each framework rule
            for (const rule of this.rules) {
                let score = 0;
                let reasons = [];

                // Check for specific files (highest priority)
                if (rule.patterns) {
                    for (const pattern of rule.patterns) {
                        if (pattern.startsWith('*.')) {
                            // Glob pattern - check for any matching file
                            const ext = pattern.slice(1);
                            try {
                                const files = await fs.readdir(projectPath);
                                const match = files.find(f => f.endsWith(ext));
                                if (match) {
                                    score += 30;
                                    reasons.push(`Found: ${match}`);
                                }
                            } catch {}
                        } else {
                            const filePath = path.join(projectPath, pattern);
                            try {
                                await fs.access(filePath);
                                score += 30;
                                reasons.push(`Found: ${pattern}`);
                            } catch {}
                        }
                    }
                }

                // Check package.json dependencies
                if (packageJson && rule.packageDependencies) {
                    const deps = {
                        ...packageJson.dependencies,
                        ...packageJson.devDependencies
                    };

                    // Check requireDependency (strict match)
                    if (rule.requireDependency) {
                        if (!deps[rule.requireDependency]) {
                            continue; // Skip this rule entirely
                        }
                    }

                    for (const dep of rule.packageDependencies) {
                        if (deps[dep]) {
                            score += 20;
                            reasons.push(`Dependency: ${dep}`);
                        }
                    }
                }

                // Update result if this is the best match
                if (score > result.confidence) {
                    result.framework = rule.name;
                    result.confidence = Math.min(score, 100);
                    result.defaultPort = rule.defaultPort;
                    result.command = rule.command;
                    result.metadata = { reasons };
                }
            }

            // If Next.js is detected but also has Vite, prefer Next.js
            if (result.framework === 'React' && packageJson) {
                const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };
                if (deps.next) {
                    result.framework = 'Next.js';
                    result.defaultPort = 3000;
                    result.command = 'npm run dev';
                    result.metadata.note = 'Detected Next.js from dependencies';
                }
            }

            return result;

        } catch (error) {
            console.error(`Framework detection error for ${projectPath}:`, error.message);
            return result;
        }
    }

    /**
     * Get supported frameworks
     * @returns {Array} List of supported frameworks
     */
    getSupportedFrameworks() {
        return this.rules.map(r => ({
            name: r.name,
            port: r.defaultPort,
            command: r.command
        }));
    }
}

module.exports = { FrameworkDetector };
