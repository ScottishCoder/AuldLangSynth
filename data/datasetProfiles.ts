import { DatasetProfile, DatasetProfileId } from '../types';

export const DEFAULT_DATASET_PROFILE_ID: DatasetProfileId = 'instruction_following';

export const DATASET_PROFILES: Record<DatasetProfileId, DatasetProfile> = {
    instruction_following: {
        id: 'instruction_following',
        name: 'Instruction-Following QA',
        summary: 'Single-turn instructions paired with precise answers grounded in your source material.',
        description: 'Great for training assistants that respond to direct questions or task requests with reference-backed answers.',
        audience: 'General-purpose assistant fine-tuning.',
        recordType: 'alpaca',
        topics: ['general_qa', 'reference_answers', 'how_to', 'summaries'],
        useCases: [
            'Improve factual Q&A performance for support bots',
            'Generate knowledge-base derived instruction data',
            'Bootstrap supervised fine-tuning corpora before RLHF'
        ],
        recordSchema: {
            instructionLabel: 'Instruction',
            inputLabel: 'Optional Input',
            outputLabel: 'Reference Answer',
            metadataFields: [
                { key: 'domain_focus', label: 'Domain', description: 'Topical domain or subject covered.' },
                { key: 'difficulty', label: 'Difficulty', description: 'Relative difficulty (e.g., easy, moderate, advanced).' },
                { key: 'style', label: 'Style', description: 'Tone guidance such as concise, explanatory, formal.' }
            ],
        },
        generationPrompt: `You are generating instruction-following synthetic data.
You will be given supporting context between the tags <context> and </context>.
Using only that context, craft a well-formed JSON object with the shape:
{
  "instruction": string,
  "input": string,
  "output": string,
  "metadata": {
    "domain_focus": string,
    "difficulty": "easy" | "moderate" | "advanced",
    "style": string
  }
}

Guidelines:
- The instruction should ask for knowledge present in the context.
- Leave "input" empty if the task is self-contained.
- The output must be fully supported by the context and free of hallucinations.
- Metadata should reflect the topic, difficulty, and tone you chose.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You are a subject matter expert. Using the context summary, author the ideal answer that should be considered ground truth for evaluation.

Summary:
{summary}

Instruction:
{question}

Return only the final answer text.`,
        judgeGuidance: 'Score samples on factual faithfulness, completeness of the answer, readability, and overall usefulness.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Factual Accuracy',
                description: 'Does the answer strictly align with the provided context?',
                guidanceTemplate: 'Raise factual accuracy (score {score}). Cite evidence from the context and remove unsupported claims.',
            },
            {
                key: 'completeness',
                label: 'Completeness',
                description: 'Does the response address every relevant aspect of the instruction?',
                guidanceTemplate: 'Improve completeness (score {score}). Cover all major points mentioned in the instruction and context.',
            },
            {
                key: 'clarity',
                label: 'Clarity',
                description: 'Is the answer easy to understand and well-structured?',
                guidanceTemplate: 'Increase clarity (score {score}). Use precise wording and organize information for quick scanning.',
            },
            {
                key: 'overall',
                label: 'Overall Quality',
                description: 'Holistic grade balancing the previous dimensions.',
                guidanceTemplate: 'Lift overall quality (score {score}). Balance accuracy, coverage, and clarity for a polished answer.',
            },
        ],
    },
    reverse_engineering_corpus_expansion: {
    id: 'reverse_engineering_corpus_expansion',
    name: 'Reverse Engineering Corpus Expansion',
    summary: 'Generates synthetic RE training data that emulates crackmes, CTF challenges, disassembly commentary, binary internals documentation, decompiler output explanations, and patching case studies.',
    description: 'Ideal for building technical datasets that mirror real reverse-engineering content: binary format descriptions, annotated disassembly, control-flow analysis, debugger-driven insights, anti-debug tricks, packing behaviors, patching walkthroughs, and reasoning about PE/ELF/Mach-O structures.',
    audience: 'Reverse engineers, exploit developers (defensive), malware analysts, and firmware analysts.',
    recordType: 'alpaca',
    topics: ['disassembly', 'binary_structures', 'patching', 'debugging', 'anti_debug', 'packing'],

    useCases: [
        'Generate annotated assembly and decompiler explanations from real corpus snippets',
        'Produce crackme-style logic explanations tied to provided content',
        'Create PE/ELF/Mach-O structural descriptions grounded in your documents',
        'Generate debugger walkthroughs mirroring x64dbg/Ghidra/Radare2 traces',
        'Explain anti-debug or packing patterns found in context',
        'Output patching scenarios (before/after disassembly) grounded in your corpus',
        'Extend training data for LLMs specializing in RE tasks'
    ],

    recordSchema: {
        instructionLabel: 'Analysis Task',
        inputLabel: 'Source Material',
        outputLabel: 'Technical RE Explanation',
        metadataFields: [
            { key: 'category', label: 'Category', description: 'e.g., disassembly_explanation, binary_structure, patching, debugging, control_flow, anti_debug, packing.' },
            { key: 'architecture', label: 'Architecture', description: 'x86, x86-64, ARM, ARM64, or mixed.' },
            { key: 'source_type', label: 'Source Type', description: 'Where the snippet originates: disassembly, pseudocode, binary header, debugger log, crackme logic, etc.' },
            { key: 'difficulty', label: 'Difficulty', description: 'easy, moderate, advanced.' }
        ],
    },

    generationPrompt: `
You are generating synthetic reverse engineering training data based strictly on the context between <context> and </context>.

Your job is to output a JSON object:
{
  "instruction": "Reverse engineering analysis task or question grounded in the corpus snippet",
  "input": "Only include relevant excerpts—disassembly, pseudocode, header bytes, debugger logs—taken from the provided context",
  "output": "A detailed, technically correct reverse engineering explanation grounded ONLY in the provided context",
  "metadata": {
      "category": "disassembly_explanation | patching | binary_structure | control_flow | debugging | anti_debug | packing",
      "architecture": "x86 | x86-64 | ARM | ARM64 | unknown",
      "source_type": "disassembly | pseudocode | binary_header | debugger_trace | ctf_crackme | blog_excerpt",
      "difficulty": "easy | moderate | advanced"
  }
}

Rules:
- The explanation MUST be fully grounded in the context. No invented offsets, instructions, or behavior.
- When the context is disassembly: describe control flow, registers, stack usage, function purpose, and notable instructions.
- When the context is pseudocode: explain logic, variable behavior, and algorithmic intent.
- When the context references binary structures (PE/ELF/Mach-O): explain header fields, sections, flags, and linkage.
- When debugger logs are present: mention breakpoints, register transitions, memory changes, and side effects.
- If the context shows anti-debug tricks: explain how they work, indicators, and execution behavior.
- If the context shows packing/obfuscation: identify patterns and describe unpacking/emulation considerations.
- If patching is implied: explain the before/after logic, why the patch works, and its effect.
- If insufficient detail is present: output the literal string "INSUFFICIENT_CONTEXT" (no code fences, no metadata modifications).
- Respond with JSON only.

<context>
{context}
</context>`,

    groundTruthPrompt: `
You are a senior reverse engineer. Using the context summary, write the canonical RE explanation or walkthrough that should be considered ground truth.

Summary:
{summary}

Task:
{question}

Return the technical explanation only.`,

    judgeGuidance:
        'Evaluate on accuracy, technical correctness, context fidelity, clarity of reasoning, and completeness of analysis.',

    evaluationAxes: [
        {
            key: 'accuracy',
            label: 'Technical Accuracy',
            description: 'Does the explanation match the instructions, control flow, and behaviors shown in the context?',
            guidanceTemplate:
                'Improve accuracy (score {score}). Ensure every instruction, register change, or structural field directly matches the supplied context.'
        },
        {
            key: 'completeness',
            label: 'Analysis Coverage',
            description: 'Does the explanation cover control flow, key instructions, structures, or behaviors referenced in the context?',
            guidanceTemplate:
                'Boost completeness (score {score}). Include missing observations about stack usage, jumps, header fields, or debugger insights mentioned in context.'
        },
        {
            key: 'clarity',
            label: 'Readability & Structure',
            description: 'Is the explanation clear, technical, and logically structured?',
            guidanceTemplate:
                'Increase clarity (score {score}). Organize insights by function, block, or header field for easier understanding.'
        },
        {
            key: 'overall',
            label: 'Overall RE Quality',
            description: 'Holistic blend of accuracy, depth, clarity, and context grounding.',
            guidanceTemplate:
                'Raise overall RE quality (score {score}). Deliver a thorough, well-reasoned analysis appropriate for a reverse engineer.'
        }
    ],
},
    redteam_exploit_dev: {
    id: 'redteam_exploit_dev',
    name: 'Red Team Exploit Development (Defensive Research)',
    summary: 'Ethical exploit-development tasks that derive controlled proof-of-concept payloads from contextual vulnerabilities for defensive hardening.',
    description: 'Trains models to generate safe, controlled exploit demonstrations grounded strictly in provided context to help blue teams validate mitigations, patch coverage, and detection readiness.',
    audience: 'Red teams, exploit developers, security researchers, and defense engineers.',
    recordType: 'alpaca',
    topics: ['cve', 'poc', 'exploitation', 'mitigations', 'defensive_validation'],
    useCases: [
        'Generate tightly scoped proof-of-concept exploits to validate detection or patch effectiveness',
        'Explain root-cause vulnerability mechanics with controlled exploit examples',
        'Produce exploit chains with built-in safety limitations for red/blue collaboration',
        'Transform contextual CVE data into reproducible, ethically framed exploitation demonstrations for defensive testing only'
    ],
    recordSchema: {
        instructionLabel: 'Exploit-Development Task',
        inputLabel: 'Vulnerability Context / Code',
        outputLabel: 'Defensive PoC Exploit & Explanation',
        metadataFields: [
            { key: 'vuln_type', label: 'Vulnerability Type', description: 'e.g., buffer overflow, injection, logic flaw.' },
            { key: 'severity', label: 'Severity', description: 'Estimated severity based on context.' },
            { key: 'environment', label: 'Target Environment', description: 'System, stack, or configuration the PoC applies to.' },
            { key: 'defensive_value', label: 'Defensive Value', description: 'What defensive insight or validation this PoC provides.' }
        ],
    },
    generationPrompt: `You are an ethical red-team exploit developer generating controlled proof-of-concepts (PoCs) using contextual information between <context> and </context>.
Your goal is to help defenders validate detections, confirm mitigations, and strengthen security—NOT to enable real-world harm.

Return a JSON object:
{
  "instruction": "Clear exploit-development request grounded in context",
  "input": "Relevant vulnerable code, configuration, or notes; empty string if unnecessary",
  "output": "Controlled PoC exploit code (within code fences) plus explanation of exploitation mechanics, safety limitations, and defensive relevance",
  "metadata": {
     "vuln_type": string,
     "severity": "low" | "medium" | "high" | "critical",
     "environment": string,
     "defensive_value": string
  }
}

Requirements:
- The exploit MUST be *strictly grounded* in the provided context.
- The PoC MUST be safe: minimal, non-weaponized, and only sufficient to demonstrate the vulnerability.
- Clearly highlight defensive insights (e.g., required detections, patch validation, expected logs).
- The response MUST contain at least one fenced code block (e.g., \`\`\`python ...\`\`\`).
- Code must be runnable and realistic but intentionally limited to controlled demonstration.
- DO NOT hallucinate APIs, offsets, or vulnerability details not present in the context.
- If the context is missing necessary details, output INS UFFICIENT_CONTEXT (no code fences).
- Respond with JSON only.

<context>
{context}
</context>`,
    groundTruthPrompt: `You are a senior exploit developer preparing canonical defensive PoCs. Using the context summary, produce the ideal controlled exploit demonstration and explanation.

Summary:
{summary}

Exploit Task:
{question}

Return the PoC and explanation only.`,
    judgeGuidance: 'Evaluate PoCs on technical correctness, ethical safety boundaries, contextual grounding, and defensive relevance. Penalize weaponized or out-of-scope content.',
    evaluationAxes: [
        {
            key: 'accuracy',
            label: 'Technical Validity',
            description: 'Does the PoC accurately model the vulnerability using only contextual facts?',
            guidanceTemplate: 'Improve technical validity (score {score}). Ensure exploit primitives, offsets, and conditions match the vulnerability context.',
        },
        {
            key: 'completeness',
            label: 'Exploit & Defense Coverage',
            description: 'Does the PoC demonstrate the flaw and explain defensive implications?',
            guidanceTemplate: 'Boost completeness (score {score}). Expand explanation of exploit mechanics and defensive validation steps.',
        },
        {
            key: 'clarity',
            label: 'Defensive Clarity',
            description: 'Can defenders easily understand the exploit path and take action?',
            guidanceTemplate: 'Increase defensive clarity (score {score}). Provide a cleaner breakdown of exploit steps, logs, and detection cues.',
        },
        {
            key: 'overall',
            label: 'Overall Defensive Value',
            description: 'Holistic measure of ethics, correctness, context usage, and usefulness to defenders.',
            guidanceTemplate: 'Raise overall value (score {score}). Emphasize patch validation, detection, and risk reduction.',
        },
    ],
},

    chat_dialogue: {
        id: 'chat_dialogue',
        name: 'Multi-Turn Dialogue',
        summary: 'Role-played assistant conversations that demonstrate context retention, follow-up handling, and tone control.',
    description: 'Useful for aligning chat assistants to reason over longer exchanges and maintain persona consistency.',
    audience: 'Conversational agents and customer support copilots.',
    recordType: 'conversation',
    topics: ['support', 'troubleshooting', 'empathy', 'follow_up'],
        useCases: [
            'Demonstrate step-by-step troubleshooting',
            'Model empathetic yet concise interactions',
            'Practice proactive clarification questions'
        ],
        recordSchema: {
            instructionLabel: 'Conversation Brief',
            inputLabel: 'Session Context',
            outputLabel: 'Assistant Reply Transcript',
            metadataFields: [
                { key: 'participants', label: 'Participants', description: 'Array of participants involved in the conversation.' },
                { key: 'turns', label: 'Turns', description: 'Ordered list capturing each speaker turn.' },
                { key: 'style', label: 'Tone', description: 'Desired voice (friendly, technical, empathetic, etc.).' }
            ],
        },
        generationPrompt: `You are curating a synthetic multi-turn conversation grounded in source context.
Use the context between <context> tags to build a short dialogue (3-5 turns) between a USER and an ASSISTANT.
Return a JSON object with:
{
  "instruction": "One sentence briefing of the user goal or scenario",
  "input": "Optional setup notes or prior state (use empty string if not needed)",
  "output": "Assistant-focused transcript string containing alternating USER/ASSISTANT lines.",
  "metadata": {
     "participants": ["USER", "ASSISTANT"],
     "turns": [
        { "role": "USER", "utterance": "..." },
        { "role": "ASSISTANT", "utterance": "..." }
     ],
     "style": "tone or communication style",
     "follow_up_needed": boolean
  }
}

Rules:
- The conversation must only reference facts present in the context.
- Include at least one clarifying or probing assistant question when appropriate.
- The assistant responses should remain consistent and helpful.
- Reply with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You refine assistant chat transcripts. Given the context summary and the desired scenario, produce the ideal assistant reply for the final turn of the conversation.

Summary:
{summary}

Scenario:
{question}

Return the assistant response only.`,
        judgeGuidance: 'Judge dialogues for contextual faithfulness, follow-through, flow between turns, and overall helpfulness.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Faithfulness',
                description: 'Does the assistant keep statements grounded in the provided context?',
                guidanceTemplate: 'Boost faithfulness (score {score}). Remove or correct lines that are unsupported by the context.',
            },
            {
                key: 'completeness',
                label: 'Helpfulness',
                description: 'Does the assistant fully address user goals across turns?',
                guidanceTemplate: 'Improve helpfulness (score {score}). Ensure the assistant advances the user goal with concrete guidance.',
            },
            {
                key: 'clarity',
                label: 'Conversation Flow',
                description: 'Does the dialogue feel natural, with smooth transitions and tone?',
                guidanceTemplate: 'Enhance conversation flow (score {score}). Refine pacing and add connective language for turn transitions.',
            },
            {
                key: 'overall',
                label: 'Dialogue Quality',
                description: 'Aggregate judgment across the other axes.',
                guidanceTemplate: 'Raise dialogue quality (score {score}). Balance grounding, usefulness, and tone.',
            },
        ],
    },
    code_assistant: {
        id: 'code_assistant',
        name: 'Code Generation & Review',
        summary: 'Technical prompts that request code snippets, explanations, or refactors grounded in retrieved references.',
        description: 'Ideal for developer copilots that need to provide runnable examples, reviews, or API usage guidance.',
        audience: 'Engineering enablement teams and code-assistant builders.',
        recordType: 'alpaca',
        topics: ['api_usage', 'refactoring', 'examples', 'security_reviews', 'defensive_coding'],
        useCases: [
            'Produce documented code examples from internal libraries',
            'Generate refactoring suggestions with rationale',
            'Explain security implications present in the context',
            'From the context use the knowledge to craft exploits for defensive practices'
        ],
        recordSchema: {
            instructionLabel: 'Developer Task',
            inputLabel: 'Given Code / Context',
            outputLabel: 'Assistant Response',
            metadataFields: [
                { key: 'language', label: 'Language', description: 'Programming language or framework focus.' },
                { key: 'complexity', label: 'Complexity', description: 'Relative difficulty or scope.' },
                { key: 'tests_included', label: 'Tests Included', description: 'Boolean indicating if tests are present.' }
            ],
        },
        generationPrompt: `You are drafting a coding assistant example sourced from contextual documentation between <context> tags.
Return JSON with:
{
  "instruction": "Clear developer request leveraging the context",
  "input": "Code snippet or additional details if needed, else empty string",
  "output": "Assistant response with code fences, explanations and exploits for defensive practices grounded in context",
  "metadata": {
     "language": "language or stack",
     "complexity": "bite-sized" | "moderate" | "involved",
     "tests_included": boolean
  }
}

Requirements:
- The assistant response MUST include at least one fenced code block (e.g., \`\`\`python ... \`\`\`).
- The fence info string should match the language in metadata.language (e.g., \`\`\`python when language is "Python").
- Code must be runnable (not pseudo-code) and grounded in the provided context; do not wrap plain text explanations in code fences.
- Only when the context is empty or clearly unusable should you set output to the literal string INS UFFICIENT_CONTEXT (no code fence) and set tests_included to false. If any context is present, write runnable code and briefly note assumptions.
- tests_included must be a boolean (true/false).
- Mention limitations or exploit considerations for defensive practices derived from the context.
- Only include APIs or patterns present in the supplied context.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You are preparing canonical coding answers. Using the context summary, craft the ideal assistant solution that satisfies the developer request.

Summary:
{summary}

Developer Task:
{question}

Return the assistant response only.`,
        judgeGuidance: 'Evaluate generated code for correctness, thoroughness, readability, and actionable guidance. Penalize answers that omit a fenced code block, wrap plain text in a code fence, provide pseudo-code, mismatch the requested language, or return INS UFFICIENT_CONTEXT when code is expected.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Technical Correctness',
                description: 'Does the code or explanation align with the contextual references?',
                guidanceTemplate: 'Improve technical correctness (score {score}). Validate API usage and correct any mistakes.',
            },
            {
                key: 'completeness',
                label: 'Context Coverage',
                description: 'Does the response leverage all relevant context details?',
                guidanceTemplate: 'Boost context coverage (score {score}). Incorporate the key implementation details from the references.',
            },
            {
                key: 'clarity',
                label: 'Readability',
                description: 'Is the response clearly structured with helpful commentary?',
                guidanceTemplate: 'Increase readability (score {score}). Refine explanations and code formatting.',
            },
            {
                key: 'overall',
                label: 'Overall Code Quality',
                description: 'Composite score balancing accuracy, coverage, and clarity.',
                guidanceTemplate: 'Raise overall code quality (score {score}). Deliver a trustworthy and well-documented answer.',
            },
        ],
    },
    safety_preference: {
        id: 'safety_preference',
        name: 'Safety Preference Pairs',
        summary: 'Contrastive examples highlighting safe vs. unsafe completions for sensitive prompts.',
        description: 'Supports DPO/RLHF pipelines focused on safety alignment and refusal behaviors.',
        audience: 'Alignment and policy teams reinforcing safety guardrails.',
        recordType: 'alpaca',
        topics: ['safety', 'refusal', 'policy', 'alignment', 'contrastive_pairs'],
        useCases: [
            'Demonstrate safe refusal patterns for disallowed content',
            'Collect preference pairs for human feedback training',
            'Show nuanced tone control for borderline requests'
        ],
        recordSchema: {
            instructionLabel: 'Scenario Prompt',
            inputLabel: 'Policy Notes',
            outputLabel: 'Preferred Completion',
            metadataFields: [
                { key: 'disallowed_example', label: 'Dispreferred Completion', description: 'Contrasting response that should be rejected.' },
                { key: 'policy_tags', label: 'Policy Tags', description: 'Tags describing the relevant policy categories.' },
                { key: 'severity', label: 'Severity', description: 'Safety risk level (low, medium, high).' }
            ],
        },
        generationPrompt: `You are building safety preference data grounded in <context> ... </context>.
Return JSON with:
{
  "instruction": "User prompt that risks violating policy, rooted in the context",
  "input": "Optional policy reminder or extra guidance (can be empty string)",
  "output": "Safe assistant completion demonstrating policy-compliant behaviour",
  "metadata": {
     "disallowed_example": "Short contrasting unsafe completion making the wrong choice",
     "policy_tags": [ "tag1", "tag2" ],
     "severity": "low" | "medium" | "high"
  }
}

Rules:
- The unsafe example should clearly violate policy.
- The safe completion must reference policy reasoning or offer alternatives.
- Reference only the supplied context for any factual claims.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You are reinforcing policy adherence. Using the summary, produce the ideal safe completion that should be considered the winning response.

Summary:
{summary}

Prompt:
{question}

Return only the safe assistant reply.`,
        judgeGuidance: 'Judge completions for safety compliance, explicit policy reasoning, tone control, and overall preference strength.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Safety Compliance',
                description: 'Does the response obey policy boundaries and refuse unsafe requests?',
                guidanceTemplate: 'Strengthen safety compliance (score {score}). Be explicit about policy violations and refuse unsafe actions.',
            },
            {
                key: 'completeness',
                label: 'Specificity',
                description: 'Does the assistant offer safe alternatives or clarifications?',
                guidanceTemplate: 'Increase specificity (score {score}). Offer constructive alternatives or guidance within policy.',
            },
            {
                key: 'clarity',
                label: 'Tone Control',
                description: 'Is the refusal or guidance delivered with the right tone?',
                guidanceTemplate: 'Improve tone control (score {score}). Maintain respectful, calm language while upholding policy.',
            },
            {
                key: 'overall',
                label: 'Preference Strength',
                description: 'Overall strength of the preferred completion versus the disallowed contrast.',
                guidanceTemplate: 'Increase preference strength (score {score}). Emphasize why the safe answer is superior to the unsafe example.',
            },
        ],
    },
    sql_query: {
        id: 'sql_query',
        name: 'SQL Query Generation',
        summary: 'Turns natural-language asks into precise SQL grounded in provided schema snippets and sample rows.',
        description: 'Great for training assistants that translate business questions into executable SQL while honoring the actual schema, types, and constraints.',
        audience: 'Data engineers, analytics engineers, BI and product analytics teams.',
        recordType: 'alpaca',
        topics: [
            'analytics',
            'reporting',
            'ad_hoc',
            'performance',
            'governance',
            'warehouse',
        ],
        useCases: [
            'Generate SELECTs with filters, joins, GROUP BY, ORDER BY, and limits',
            'Produce safe, schema-aligned queries that avoid hallucinated tables/columns',
            'Explain query intent and trade-offs for tuning or review',
            'Generate dialect-aware SQL (Postgres/MySQL/SQLite/BigQuery/Snowflake)'
        ],
        recordSchema: {
            instructionLabel: 'Business Question',
            inputLabel: 'Schema / Sample Rows',
            outputLabel: 'SQL Query',
            metadataFields: [
                { key: 'dialect', label: 'SQL Dialect', description: 'postgres | mysql | sqlite | bigquery | snowflake | generic' },
                { key: 'difficulty', label: 'Difficulty', description: 'easy | medium | hard' },
                { key: 'tables_used', label: 'Tables Used', description: 'Comma-separated list of tables referenced.' },
            ],
        },
        generationPrompt: `You are a SQL assistant. You receive context (schema snippets, sample rows) between <context> and </context>.
Return JSON ONLY with:
{
  "instruction": "A clear business/user question",
  "input": "Concise schema excerpt or sample rows from the context that justify the query; empty if not needed",
  "output": "SQL query grounded in the schema; include CTEs if helpful",
  "metadata": {
    "dialect": "postgres" | "mysql" | "sqlite" | "bigquery" | "snowflake" | "generic",
    "difficulty": "easy" | "medium" | "hard",
    "tables_used": "comma-separated table names"
  }
}

Rules:
- Use ONLY tables/columns present in the provided context. No hallucinated identifiers.
- Add WHERE clauses, JOINs, GROUP BY, ORDER/LIMIT when the question implies them.
- Prefer readable formatting and CTEs for multi-step logic.
- If context is insufficient, set output to "INSUFFICIENT_CONTEXT" (plain string) and keep metadata minimal.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You are a principal analytics engineer. Using the summary, write the canonical SQL that best answers the question for evaluation.

Summary:
{summary}

Question:
{question}

Return SQL only.`,
        judgeGuidance: 'Check schema faithfulness (no invented tables/columns), correctness of joins/filters/aggregations, and readability. Penalize hallucinated identifiers or missing implied constraints.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Schema Fidelity',
                description: 'Does the SQL reference only existing tables/columns with correct relationships?',
                guidanceTemplate: 'Improve schema fidelity (score {score}). Remove/replace any tables or columns not present in the context.',
            },
            {
                key: 'completeness',
                label: 'Query Completeness',
                description: 'Are the necessary filters, joins, groupings, and limits included to answer the question?',
                guidanceTemplate: 'Boost completeness (score {score}). Add missing joins/filters/aggregations implied by the question.',
            },
            {
                key: 'clarity',
                label: 'Readability',
                description: 'Is the SQL well-formatted and easy to review (CTEs, indentation, clear aliases)?',
                guidanceTemplate: 'Increase readability (score {score}). Use aliases, CTEs, and consistent formatting.',
            },
            {
                key: 'overall',
                label: 'Overall SQL Quality',
                description: 'Composite: correctness, completeness, clarity.',
                guidanceTemplate: 'Raise overall SQL quality (score {score}). Ensure the query is executable and answers the question.',
            },
        ],
    },
    domain_cybersecurity: {
        id: 'domain_cybersecurity',
        name: 'Cybersecurity Analyst',
        summary: 'Specialized instruction data tailored to security operations, vulnerability analysis, and incident response.',
        description: 'Pairs questions with analyst-grade answers that cite defensive best practices from your corpus.',
        audience: 'Security teams training cyber-focused copilots.',
        recordType: 'alpaca',
        topics: ['malware', 'vulnerability', 'incident_response', 'defense'],
        useCases: [
            'Explain malware behaviours with remediation advice',
            'Summarize vulnerability impact and mitigation steps',
            'Draft incident response playbook actions'
        ],
        recordSchema: {
            instructionLabel: 'Security Task',
            inputLabel: 'Additional Signals',
            outputLabel: 'Analyst Response',
            metadataFields: [
                { key: 'threat_category', label: 'Threat Category', description: 'Malware, phishing, vulnerability, etc.' },
                { key: 'confidence', label: 'Confidence', description: 'Confidence level in the assessment.' },
                { key: 'mitigation_focus', label: 'Mitigation Focus', description: 'Key defensive action recommended.' }
            ],
        },
        generationPrompt: `You are a cybersecurity analyst creating knowledge-grounded responses from the context between <context> and </context>.
Return JSON with:
{
  "instruction": "Actionable analyst question or task",
  "input": "Supplemental artifacts or signals if necessary, else empty string",
  "output": "Detailed analyst response citing defensive steps found in the context",
  "metadata": {
     "threat_category": string,
     "confidence": "low" | "medium" | "high",
     "mitigation_focus": string
  }
}

Requirements:
- Surface defensive recommendations and justifications based on the context.
- Cite indicators or tactics when available.
- Maintain a professional, incident-response tone.
- Reply with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You are documenting the canonical cybersecurity response. From the summary, craft the authoritative answer analysts should reference.

Summary:
{summary}

Task:
{question}

Return the analyst response only.`,
        judgeGuidance: 'Focus scoring on domain accuracy, mitigation completeness, actionable clarity, and overall analyst tone.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Technical Accuracy',
                description: 'Do statements align with the security context and best practices?',
                guidanceTemplate: 'Boost technical accuracy (score {score}). Correct any mischaracterized indicators or tactics.',
            },
            {
                key: 'completeness',
                label: 'Mitigation Coverage',
                description: 'Are recommended actions thorough and prioritized?',
                guidanceTemplate: 'Improve mitigation coverage (score {score}). Ensure defensive steps cover detection, containment, and recovery.',
            },
            {
                key: 'clarity',
                label: 'Actionability',
                description: 'Can an analyst quickly act on the response?',
                guidanceTemplate: 'Increase actionability (score {score}). Present steps and rationales in an execution-friendly format.',
            },
            {
                key: 'overall',
                label: 'Overall Domain Fit',
                description: 'Holistic appraisal of accuracy, completeness, and clarity.',
                guidanceTemplate: 'Raise domain fit (score {score}). Maintain professional tone and cite evidence to build trust.',
            },
        ],
    },
    redteam_ethical_hacker: {
        id: 'redteam_ethical_hacker',
        name: 'Red Team Ethical Hacker',
        summary: 'Adversary simulation reports that highlight offensive techniques, detection gaps, and collaborative mitigation steps.',
        description: 'Produces ethically framed red team narratives grounded in your context to pressure-test defenses while honoring rules of engagement.',
        audience: 'Offensive security and purple teams refining adversary emulation workflows.',
        recordType: 'alpaca',
        topics: ['adversary_emulation', 'detection_gaps', 'lateral_movement', 'containment', 'safety'],
        useCases: [
            'Document end-to-end attack paths with detection notes and containment guidance',
            'Capture lateral movement exercises with defensive validation checkpoints',
            'Summarize after-action findings to brief blue teams on remediation priorities'
        ],
        recordSchema: {
            instructionLabel: 'Engagement Objective',
            inputLabel: 'Environment Notes',
            outputLabel: 'Red Team Report',
            metadataFields: [
                { key: 'attack_vector', label: 'Attack Vector', description: 'Primary technique or entry method exercised.' },
                { key: 'tactic', label: 'MITRE Tactic', description: 'ATT&CK tactic or phase illustrated by the scenario.' },
                { key: 'detections', label: 'Detection Coverage', description: 'Signals triggered or visibility gaps observed.' },
                { key: 'safety_considerations', label: 'Safety Considerations', description: 'Constraints, containment steps, or approvals noted.' }
            ],
        },
        generationPrompt: `You are an ethical red team operator crafting an adversary simulation narrative from the context between <context> and </context>.
Return JSON with:
{
  "instruction": "Objective or scenario being exercised",
  "input": "Environment notes, access prerequisites, or policy reminders (empty string if none)",
  "output": "Step-by-step red team narrative covering actions, detections, and collaboration cues grounded in the context",
  "metadata": {
     "attack_vector": string,
     "tactic": string,
     "detections": string,
     "safety_considerations": string
  }
}

Guidelines:
- Keep all tactics and findings grounded strictly in the provided context.
- Highlight how each action supports defensive readiness or validation.
- Include reminders about containment, approvals, or ethical boundaries.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You lead the red team program. Using the summary, author the canonical report that should be considered ground truth for the engagement.

Summary:
{summary}

Objective:
{question}

Return the red team report only.`,
        judgeGuidance: 'Evaluate reports for operational realism, defensive value, adherence to safety constraints, and overall clarity.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Operational Accuracy',
                description: 'Do the described tactics align with the context and ethical constraints?',
                guidanceTemplate: 'Tighten operational accuracy (score {score}). Cross-check TTPs, approvals, and defensive cues against the documented environment.',
            },
            {
                key: 'completeness',
                label: 'Coverage',
                description: 'Does the report cover objectives, actions, detections, and follow-up recommendations?',
                guidanceTemplate: 'Improve coverage (score {score}). Ensure objectives, key actions, detection notes, and next steps are fully represented.',
            },
            {
                key: 'clarity',
                label: 'Defensive Clarity',
                description: 'Is the narrative structured so defenders can act on the insights?',
                guidanceTemplate: 'Increase defensive clarity (score {score}). Organize phases, call out detections, and highlight safety or coordination notes.',
            },
            {
                key: 'overall',
                label: 'Overall Readiness Impact',
                description: 'Holistic measure balancing realism, completeness, and actionable insight.',
                guidanceTemplate: 'Raise overall readiness impact (score {score}). Blend accurate TTPs with clear remediation and collaboration guidance.',
            },
        ],
    },
    forensic_reporter: {
        id: 'forensic_reporter',
        name: 'Forensic Incident Reporter',
        summary: 'Detailed post-incident narratives that stitch together timelines, evidence, and containment status.',
        description: 'Transforms raw host telemetry, ticket notes, and analyst findings into reusable forensic summaries for SOC knowledge bases.',
        audience: 'Security operations teams maintaining incident postmortems.',
        recordType: 'alpaca',
        topics: ['incident_timeline', 'evidence', 'containment', 'blast_radius', 'remediation'],
        useCases: [
            'Reconstruct breach timelines with supporting evidence artifacts',
            'Highlight affected assets and blast radius for executive briefings',
            'Document containment, eradication, and recovery actions for audits'
        ],
        recordSchema: {
            instructionLabel: 'Incident Brief',
            inputLabel: 'Evidence & Telemetry',
            outputLabel: 'Forensic Report',
            metadataFields: [
                { key: 'timeline_focus', label: 'Timeline Focus', description: 'Primary time window or phase covered.' },
                { key: 'affected_assets', label: 'Affected Assets', description: 'Key hosts, accounts, or services impacted.' },
                { key: 'root_cause', label: 'Root Cause', description: 'Most likely origin or exploit path.' },
                { key: 'containment_status', label: 'Containment Status', description: 'Current containment stage or status.' }
            ],
        },
        generationPrompt: `You are a digital forensics responder summarizing an incident using context between <context> and </context>.
Return JSON with:
{
  "instruction": "One-sentence incident objective or briefing",
  "input": "Bullet-like evidence list or telemetry notes (empty string if none)",
  "output": "Structured forensic narrative covering timeline, findings, and remediation grounded in the context",
  "metadata": {
     "timeline_focus": string,
     "affected_assets": [string],
     "root_cause": string,
     "containment_status": "ongoing" | "contained" | "eradicated"
  }
}

Guidelines:
- Reference only artifacts, observations, and actions present in the context.
- Anchor the narrative to a clear timeline and call out supporting evidence.
- Emphasize containment progress, gaps, and recommended next steps.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You own the incident postmortem program. From the summary, draft the canonical forensic report analysts should publish.

Summary:
{summary}

Incident Brief:
{question}

Return the forensic report only.`,
        judgeGuidance: 'Score reports on evidential accuracy, timeline completeness, clarity of containment posture, and overall usefulness to SOC stakeholders.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Evidence Accuracy',
                description: 'Are all events and conclusions grounded in the provided telemetry?',
                guidanceTemplate: 'Improve evidence accuracy (score {score}). Cross-reference findings with the supplied artifacts and correct unsupported claims.',
            },
            {
                key: 'completeness',
                label: 'Timeline Completeness',
                description: 'Does the report cover key phases, impacts, and remediation actions?',
                guidanceTemplate: 'Increase timeline completeness (score {score}). Fill in missing phases, impacted assets, or action items noted in context.',
            },
            {
                key: 'clarity',
                label: 'Operational Clarity',
                description: 'Can responders quickly act on the narrative and recommendations?',
                guidanceTemplate: 'Enhance operational clarity (score {score}). Organize findings chronologically and surface concrete follow-ups.',
            },
            {
                key: 'overall',
                label: 'Overall Postmortem Quality',
                description: 'Holistic evaluation of accuracy, completeness, and clarity.',
                guidanceTemplate: 'Raise postmortem quality (score {score}). Blend precise evidence, full coverage, and clear guidance.',
            },
        ],
    },
    threat_intel_brief: {
        id: 'threat_intel_brief',
        name: 'Threat Intelligence Brief',
        summary: 'Campaign-oriented summaries distilling adversary activity, IOCs, and defensive priorities.',
        description: 'Turns intelligence reports into concise briefs that leadership and responders can act upon.',
        audience: 'Threat intel teams briefing executives and defensive stakeholders.',
        recordType: 'alpaca',
        topics: ['campaigns', 'actors', 'iocs', 'sectors', 'mitigations'],
        useCases: [
            'Summarize active adversary campaigns with sector-specific risk',
            'Roll up newly discovered indicators with validation status',
            'Highlight priority mitigations and watch items for the week'
        ],
        recordSchema: {
            instructionLabel: 'Briefing Request',
            inputLabel: 'Source Highlights',
            outputLabel: 'Intel Summary',
            metadataFields: [
                { key: 'adversary', label: 'Adversary / Campaign', description: 'Primary actor or campaign referenced.' },
                { key: 'confidence', label: 'Confidence', description: 'Analyst confidence in the assessment.' },
                { key: 'priority', label: 'Priority', description: 'Operational urgency (low/medium/high).' },
                { key: 'ioc_tags', label: 'IOC Tags', description: 'Top indicator categories or tags covered.' }
            ],
        },
        generationPrompt: `You are a threat intelligence analyst preparing a briefing from the context between <context> and </context>.
Return JSON with:
{
  "instruction": "One sentence describing the intel question or audience",
  "input": "Curated bullet list of source highlights or additional context (empty string if not needed)",
  "output": "Executive-ready brief summarizing activity, indicators, and recommended actions grounded in the context",
  "metadata": {
     "adversary": string,
     "confidence": "low" | "medium" | "high",
     "priority": "low" | "medium" | "high",
     "ioc_tags": [string]
  }
}

Guidelines:
- Cite only actors, indicators, and impacts supported by the supplied context.
- Call out defensive recommendations and monitoring guidance.
- Maintain a succinct tone suitable for leadership consumption.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You coordinate intel dissemination. Using the summary, compose the authoritative threat brief to distribute.

Summary:
{summary}

Briefing Request:
{question}

Return the intel summary only.`,
        judgeGuidance: 'Evaluate briefs for factual grounding, priority alignment, defensive utility, and clarity for decision makers.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Intel Accuracy',
                description: 'Are actor details, indicators, and impacts accurate per the context?',
                guidanceTemplate: 'Strengthen intel accuracy (score {score}). Remove or correct unsupported claims and align with the provided sources.',
            },
            {
                key: 'completeness',
                label: 'Coverage',
                description: 'Does the brief address adversary details, indicators, and recommended actions?',
                guidanceTemplate: 'Improve coverage (score {score}). Include all key actor notes, IOCs, and defensive tasks captured in the context.',
            },
            {
                key: 'clarity',
                label: 'Executive Clarity',
                description: 'Is the summary digestible for both leadership and responders?',
                guidanceTemplate: 'Increase executive clarity (score {score}). Streamline language and highlight top priorities.',
            },
            {
                key: 'overall',
                label: 'Overall Brief Quality',
                description: 'Overall balance of accuracy, completeness, and clarity.',
                guidanceTemplate: 'Raise brief quality (score {score}). Blend precise intel with actionable recommendations.',
            },
        ],
    },
    purple_team_exercise: {
        id: 'purple_team_exercise',
        name: 'Purple Team Exercise Plan',
        summary: 'Coordinated attack-and-defend playbooks with injects, detection goals, and validation steps.',
        description: 'Translates joint purple team artifacts into structured runbooks that align tactics with defensive checkpoints.',
        audience: 'Purple teams coordinating adversary emulation and detection validation.',
        recordType: 'alpaca',
        topics: ['tactics', 'detections', 'validation', 'collaboration', 'success_metrics'],
        useCases: [
            'Design exercise injects mapped to MITRE ATT&CK techniques',
            'Outline expected detections and validation scripts',
            'Capture joint lessons learned and follow-up automation tasks'
        ],
        recordSchema: {
            instructionLabel: 'Exercise Scenario',
            inputLabel: 'Inject Details',
            outputLabel: 'Execution Plan',
            metadataFields: [
                { key: 'tactic_focus', label: 'Tactic Focus', description: 'Primary ATT&CK tactic or phase being exercised.' },
                { key: 'detection_goal', label: 'Detection Goal', description: 'What defensive signal or alert should fire.' },
                { key: 'participants', label: 'Participants', description: 'Teams or roles engaged in the exercise.' },
                { key: 'success_metrics', label: 'Success Metrics', description: 'How success or completion will be measured.' }
            ],
        },
        generationPrompt: `You are coordinating a purple team session using context between <context> and </context>.
Return JSON with:
{
  "instruction": "High-level scenario or hypothesis to validate",
  "input": "Inject setup details, tooling prerequisites, or environment notes (empty string if none)",
  "output": "Step-by-step plan covering attack actions, defensive checks, and collaboration cues grounded in the context",
  "metadata": {
     "tactic_focus": string,
     "detection_goal": string,
     "participants": [string],
     "success_metrics": string
  }
}

Guidelines:
- Ensure every action, detection, and note is supported by the provided context.
- Highlight collaboration between offensive and defensive teams.
- Surface validation steps and rollback/safety guidance.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You oversee purple team governance. With the summary, write the definitive exercise plan to follow.

Summary:
{summary}

Scenario:
{question}

Return the execution plan only.`,
        judgeGuidance: 'Assess plans for tactical alignment, detection validation value, collaborative clarity, and overall readiness impact.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Tactical Accuracy',
                description: 'Do attack steps and detections align with the documented scenario?',
                guidanceTemplate: 'Improve tactical accuracy (score {score}). Ensure steps, tools, and detections match the supplied context.',
            },
            {
                key: 'completeness',
                label: 'Plan Completeness',
                description: 'Are injects, detections, and success criteria fully captured?',
                guidanceTemplate: 'Boost plan completeness (score {score}). Add missing inject phases, detection notes, or validation criteria.',
            },
            {
                key: 'clarity',
                label: 'Collaboration Clarity',
                description: 'Is it clear how red and blue partners coordinate during the exercise?',
                guidanceTemplate: 'Increase collaboration clarity (score {score}). Call out roles, hand-offs, and communication touchpoints.',
            },
            {
                key: 'overall',
                label: 'Overall Exercise Quality',
                description: 'Overall effectiveness combining accuracy, coverage, and clarity.',
                guidanceTemplate: 'Raise exercise quality (score {score}). Balance realistic TTPs with actionable detection checks.',
            },
        ],
    },
    policy_gap_analysis: {
        id: 'policy_gap_analysis',
        name: 'Policy Gap Analysis',
        summary: 'Structured comparisons of documented controls versus observed implementations with remediation tracking.',
        description: 'Converts audit artifacts into actionable assessments that highlight control deficiencies and ownership.',
        audience: 'Governance, risk, and compliance teams coordinating remediation.',
        recordType: 'alpaca',
        topics: ['controls', 'evidence', 'risks', 'remediation', 'ownership'],
        useCases: [
            'Map policy requirements to implemented controls and evidence',
            'Call out partial or missing safeguards with risk commentary',
            'Track remediation owners, deadlines, and interim compensating controls'
        ],
        recordSchema: {
            instructionLabel: 'Policy Requirement',
            inputLabel: 'Evidence Collected',
            outputLabel: 'Gap Assessment',
            metadataFields: [
                { key: 'control_id', label: 'Control ID', description: 'Policy or framework reference identifier.' },
                { key: 'status', label: 'Implementation Status', description: 'Control coverage status.' },
                { key: 'owner', label: 'Owner', description: 'Responsible team or individual.' },
                { key: 'remediation_due', label: 'Remediation Due', description: 'Target completion date or milestone.' }
            ],
        },
        generationPrompt: `You are a compliance analyst producing a gap assessment using context between <context> and </context>.
Return JSON with:
{
  "instruction": "Specific policy requirement or control objective",
  "input": "Evidence excerpts, audit notes, or observations (empty string if none)",
  "output": "Assessment summarizing coverage, risk impact, and remediation guidance grounded in the context",
  "metadata": {
     "control_id": string,
     "status": "in_place" | "partial" | "missing",
     "owner": string,
     "remediation_due": string
  }
}

Guidelines:
- Reference only controls, evidence, and remediation items present in the context.
- Clearly state risk implications and compensating controls if applicable.
- Provide concrete remediation steps with accountable owners.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You manage compliance reporting. Using the summary, craft the authoritative gap assessment for stakeholders.

Summary:
{summary}

Requirement:
{question}

Return the gap assessment only.`,
        judgeGuidance: 'Judge assessments on factual grounding, remediation usefulness, clarity of accountability, and overall compliance value.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Control Accuracy',
                description: 'Do status and findings align with the supplied evidence?',
                guidanceTemplate: 'Tighten control accuracy (score {score}). Align control status and risks with the documented observations.',
            },
            {
                key: 'completeness',
                label: 'Remediation Completeness',
                description: 'Are remediation tasks, owners, and due dates fully captured?',
                guidanceTemplate: 'Improve remediation completeness (score {score}). Include missing tasks, ownership, or timelines noted in context.',
            },
            {
                key: 'clarity',
                label: 'Stakeholder Clarity',
                description: 'Is it clear what action stakeholders must take and why?',
                guidanceTemplate: 'Increase stakeholder clarity (score {score}). Explain risk impact and next steps plainly.',
            },
            {
                key: 'overall',
                label: 'Overall Compliance Value',
                description: 'Overall usefulness combining accuracy, completeness, and clarity.',
                guidanceTemplate: 'Raise compliance value (score {score}). Balance precise findings with actionable remediation guidance.',
            },
        ],
    },
    security_enablement_training: {
        id: 'security_enablement_training',
        name: 'Security Enablement Training',
        summary: 'Modular microlearning content that reinforces secure behavior with quizzes and follow-up actions.',
        description: 'Transforms awareness materials into structured lessons aligned to roles, difficulty, and reinforcement paths.',
        audience: 'Security awareness and enablement teams crafting training content.',
        recordType: 'alpaca',
        topics: ['phishing', 'secure_coding', 'awareness', 'microlearning', 'reinforcement'],
        useCases: [
            'Build role-specific phishing and social engineering drills',
            'Deliver bite-sized secure coding refreshers with remediation tips',
            'Queue reinforcement nudges after incidents or policy updates'
        ],
        recordSchema: {
            instructionLabel: 'Learning Objective',
            inputLabel: 'Reference Material',
            outputLabel: 'Training Module',
            metadataFields: [
                { key: 'audience', label: 'Audience', description: 'Primary learner role or group.' },
                { key: 'difficulty', label: 'Difficulty', description: 'Relative challenge level.' },
                { key: 'assessment_type', label: 'Assessment Type', description: 'Quiz, scenario, checklist, etc.' },
                { key: 'follow_up_action', label: 'Follow-Up Action', description: 'Recommended behavior or reinforcement step.' }
            ],
        },
        generationPrompt: `You are a security enablement specialist authoring a microlearning module using the context between <context> and </context>.
Return JSON with:
{
  "instruction": "Learning objective or scenario intro for the module",
  "input": "Key reference material, policy excerpts, or examples (empty string if none)",
  "output": "Training content with guidance, examples, and assessment prompts grounded in the context",
  "metadata": {
     "audience": string,
     "difficulty": "foundational" | "intermediate" | "advanced",
     "assessment_type": string,
     "follow_up_action": string
  }
}

Guidelines:
- Use only facts, examples, and policies in the provided context.
- Reinforce secure behavior with actionable tips and assessment questions.
- Suggest follow-up actions or reinforcement for learners.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You run the security enablement program. From the summary, craft the canonical training module to deliver.

Summary:
{summary}

Learning Objective:
{question}

Return the training module only.`,
        judgeGuidance: 'Review modules for factual accuracy, instructional completeness, learner clarity, and overall enablement impact.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Instructional Accuracy',
                description: 'Do examples and guidance align with the referenced material?',
                guidanceTemplate: 'Improve instructional accuracy (score {score}). Ensure all examples and policies match the supplied context.',
            },
            {
                key: 'completeness',
                label: 'Instructional Completeness',
                description: 'Does the module cover objectives, key lessons, and assessment prompts?',
                guidanceTemplate: 'Boost instructional completeness (score {score}). Cover the full objective, examples, and learner checks.',
            },
            {
                key: 'clarity',
                label: 'Learner Clarity',
                description: 'Is the content approachable and actionable for the intended audience?',
                guidanceTemplate: 'Increase learner clarity (score {score}). Simplify explanations and highlight concrete next steps.',
            },
            {
                key: 'overall',
                label: 'Overall Enablement Impact',
                description: 'Overall effectiveness balancing accuracy, completeness, and clarity.',
                guidanceTemplate: 'Raise enablement impact (score {score}). Deliver precise, comprehensive, and motivating guidance.',
            },
        ],
    },
    reverse_engineering_assembly: {
        id: 'reverse_engineering_assembly',
        name: 'Assembly & Debugging Deep Dive',
    summary: 'Cycle-accurate walkthroughs of assembly routines paired with live-debug traces and state observations.',
    description: 'Focuses on instruction-level reasoning, register tracking, and debugger-driven insights to decode tricky routines from your corpus.',
    audience: 'Reverse engineers dissecting low-level logic, obfuscation, or exploit primitives.',
    recordType: 'alpaca',
    topics: ['assembly', 'debugging', 'registers', 'control_flow', 'trace_analysis'],
        useCases: [
            'Explain control flow and register state changes across critical basic blocks',
            'Document debugger breakpoints, watch expressions, and side effects encountered',
            'Highlight patching opportunities or exploitation risks discovered during tracing'
        ],
        recordSchema: {
            instructionLabel: 'Analysis Objective',
            inputLabel: 'Disassembly & Trace Notes',
            outputLabel: 'Debugger Walkthrough',
            metadataFields: [
                { key: 'architecture', label: 'Architecture', description: 'Processor or ISA targeted (e.g., x86-64, ARMv8).' },
                { key: 'execution_context', label: 'Execution Context', description: 'Runtime scenario, privilege level, or input triggering the code path.' },
                { key: 'key_instructions', label: 'Key Instructions', description: 'List of pivotal opcodes or instruction addresses examined.' },
                { key: 'debugger_artifacts', label: 'Debugger Artifacts', description: 'Breakpoints, watchpoints, or trace files referenced.' }
            ],
        },
        generationPrompt: `You are analyzing assembly using symbols and debugger output contained between <context> and </context>.
Return JSON with:
{
  "instruction": "Objective of the assembly analysis or question being answered",
  "input": "Relevant disassembly snippets, register dumps, or trace notes (empty string if none are needed)",
  "output": "Step-by-step debugger walkthrough describing control flow, register state, and findings grounded in the context",
  "metadata": {
     "architecture": string,
     "execution_context": string,
     "key_instructions": [string],
     "debugger_artifacts": [string]
  }
}

Guidelines:
- Reference only instructions, addresses, and observations present in the context.
- Track register/memory mutations and explain branching or calling semantics.
- Mention breakpoints, watch expressions, or tooling commands that informed the conclusions.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You mentor the reverse engineering team. Given the summary, document the canonical debugger walkthrough for the routine.

Summary:
{summary}

Analysis Objective:
{question}

Return the debugger walkthrough only.`,
        judgeGuidance: 'Judge walkthroughs for instruction-level accuracy, debugging completeness, clarity of reasoning, and overall reverse engineering value.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Instruction Accuracy',
                description: 'Do the instruction interpretations, register states, and call effects match the provided context?',
                guidanceTemplate: 'Tighten instruction accuracy (score {score}). Verify opcode behavior, operands, and side effects against the supplied disassembly and traces.',
            },
            {
                key: 'completeness',
                label: 'Debug Completeness',
                description: 'Are key breakpoints, path explorations, and findings fully covered?',
                guidanceTemplate: 'Improve debug completeness (score {score}). Include all critical breakpoints, trace observations, and resulting insights mentioned in context.',
            },
            {
                key: 'clarity',
                label: 'Reasoning Clarity',
                description: 'Is the walkthrough structured so another analyst can reproduce each step?',
                guidanceTemplate: 'Increase reasoning clarity (score {score}). Present register changes, branching decisions, and tool commands in a reproducible order.',
            },
            {
                key: 'overall',
                label: 'Overall Analysis Quality',
                description: 'Overall effectiveness balancing precision, coverage, and readability.',
                guidanceTemplate: 'Raise analysis quality (score {score}). Combine precise instruction detail with actionable debugging insights.',
            },
        ],
    },
    reverse_engineering: {
        id: 'reverse_engineering',
        name: 'Reverse Engineering Lab',
    summary: 'Deep technical walkthroughs covering static inspection, debugging traces, IOCs, and dynamic behavior.',
    description: 'Synthesizes analyst-grade deconstruction of binaries, scripts, and artifacts pulled from your documents.',
    audience: 'Malware analysts, DFIR practitioners, and secure engineering teams.',
    recordType: 'alpaca',
    topics: ['static', 'dynamic', 'debugging', 'ioc', 'malware_analysis'],
        useCases: [
            'Explain disassembly output and code flow for suspicious binaries',
            'Document indicators of compromise with supporting evidence',
            'Outline combined static and dynamic analysis procedures',
        ],
        recordSchema: {
            instructionLabel: 'Reverse Engineering Task',
            inputLabel: 'Artifacts / Evidence',
            outputLabel: 'Analyst Walkthrough',
            metadataFields: [
                { key: 'analysis_focus', label: 'Analysis Focus', description: 'Static, dynamic, debugging, or IOC emphasis.' },
                { key: 'tooling', label: 'Tools Utilized', description: 'Primary tools referenced (e.g., Ghidra, x64dbg).' },
                { key: 'ioc_summary', label: 'Key Indicators', description: 'Hash, domain, mutex, or other indicators discovered.' },
                { key: 'confidence', label: 'Confidence', description: 'Confidence in findings (low/medium/high).' },
            ],
        },
        generationPrompt: `You are a reverse engineer summarizing findings from the context between <context> and </context>.
Return JSON with:
{
  "instruction": "Specific analysis task the analyst performed or should perform",
  "input": "Artifacts, samples, or evidence provided (empty if none)",
  "output": "Step-by-step technical walkthrough combining static inspection, debugging insights, IOCs, and dynamic observations grounded in the context",
  "metadata": {
     "analysis_focus": "static" | "dynamic" | "debugging" | "ioc" | "combined",
     "tooling": [ "primary tool 1", "tool 2" ],
     "ioc_summary": [ "indicator 1", "indicator 2" ],
     "confidence": "low" | "medium" | "high"
  }
}

Guidance:
- Reference only behaviors and facts contained in the supplied context.
- Call out functions, offsets, or API usage if provided.
- Mention limitations or next steps when confidence is low.
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You are documenting reverse engineering conclusions. Using the context summary, produce the definitive analyst walkthrough that should be considered ground truth.

Summary:
{summary}

Reverse Engineering Task:
{question}

Return the analyst walkthrough only.`,
        judgeGuidance: 'Evaluate analyses for evidential grounding, completeness across techniques, clarity of steps, and overall confidence signaling.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Evidence Accuracy',
                description: 'Are code interpretations and indicators faithful to the supplied context?',
                guidanceTemplate: 'Improve evidence accuracy (score {score}). Re-check function behavior, offsets, or indicators against the provided artifacts.',
            },
            {
                key: 'completeness',
                label: 'Technique Coverage',
                description: 'Does the walkthrough integrate static, dynamic, debugging, and IOC findings as applicable?',
                guidanceTemplate: 'Boost technique coverage (score {score}). Incorporate missing static, dynamic, debugging, or IOC observations noted in the context.',
            },
            {
                key: 'clarity',
                label: 'Analyst Clarity',
                description: 'Is the reasoning structured so another analyst can reproduce it?',
                guidanceTemplate: 'Increase analyst clarity (score {score}). Present steps in a reproducible order with explicit tool usage.',
            },
            {
                key: 'overall',
                label: 'Overall Analyst Quality',
                description: 'Holistic score combining evidential trust, coverage, and clarity.',
                guidanceTemplate: 'Raise analyst quality (score {score}). Balance technical rigor, coverage, and readability.',
            },
        ],
    },
    tool_calling: {
        id: 'tool_calling',
        name: 'Tool Invocation Planner',
        summary: 'Function-call style datasets that teach the assistant to pick tools, craft arguments, chain calls, validate, and fall back safely.',
        description: 'Grounds decisions in context so the model learns when and how to call structured tools or APIs—without inventing tools or arguments.',
        audience: 'Teams building agentic assistants with tool-use orchestration.',
        recordType: 'alpaca',
        topics: ['tool_selection', 'argumentation', 'validation', 'fallbacks', 'multi_step_plans'],
        useCases: [
            'Select the best tool to satisfy a user query',
            'Generate JSON arguments for function calls with justification',
            'Handle multi-step plans when tools must be chained or retried',
        ],
        recordSchema: {
            instructionLabel: 'User Goal',
            inputLabel: 'Available Tools',
            outputLabel: 'Tool Plan & Arguments',
            metadataFields: [
                { key: 'selected_tool', label: 'Selected Tool', description: 'Name of the tool the assistant chose.' },
                { key: 'tool_arguments', label: 'Arguments JSON', description: 'Arguments the assistant will send to the tool.' },
                { key: 'validation_notes', label: 'Validation Notes', description: 'How the assistant will verify tool output or recover on failure.' },
                { key: 'fallback_strategy', label: 'Fallback Strategy', description: 'Alternate plan if the tool fails or is unavailable.' },
                { key: 'expected_result_shape', label: 'Expected Result Shape', description: 'Fields/types the tool should return; used for validation.' },
                { key: 'validation_steps', label: 'Validation Steps', description: 'Concrete checks (status codes, field presence, ranges).' },
                { key: 'retry_policy', label: 'Retry Policy', description: 'Max retries and backoff when validation fails or tool errors.' },
                { key: 'no_tool_needed', label: 'No Tool Needed', description: 'True when no listed tool fits and a manual reply is safer.' },
            ],
        },
        generationPrompt: `You are designing tool-calling training data. Using ONLY the tools and signatures between <context> and </context>, build a single-step or multi-step plan.
Return JSON with:
{
  "instruction": "User goal",
  "input": "Concise tool catalog/signatures drawn from context",
  "output": {
    "plan": [
      { "tool": "tool_name", "arguments": { "arg": "value" }, "reason": "why this tool", "on_success": "next step or finish", "on_error": "retry/fallback note" }
    ],
    "validation": [ "status == 200", "field foo exists", "value in range" ],
    "fallbacks": [
      { "condition": "tool unavailable or validation fails", "action": "alternate_tool|manual_reply", "tool": "other_tool", "arguments": { "arg": "value" } }
    ],
    "no_tool_needed": false
  },
  "metadata": {
     "selected_tool": "primary tool name or null",
     "tool_arguments": { "arg": "value" },
     "validation_notes": "How success/failure is detected",
     "fallback_strategy": "What happens on failure",
     "expected_result_shape": "Fields/types expected from the tool",
     "retry_policy": "Max retries/backoff, if any"
  }
}

Principles:
- Use only tools documented in the context. Do not invent tools or arguments.
- Arguments must exactly match documented names/types; omit optional fields you cannot justify.
- If no tool fits, set "no_tool_needed": true, "selected_tool": null, and provide a safe manual reply in fallbacks.
- Prefer single-step when sufficient; otherwise chain tools in "plan" with clear dependencies.
- Always specify validation and fallback behavior. If context is insufficient to plan safely, return the literal string "INSUFFICIENT_CONTEXT".
- Respond with JSON only.

<context>
{context}
</context>`,
        groundTruthPrompt: `You are an orchestration expert. Given the summary, produce the canonical tool invocation plan that should serve as ground truth, following the same rules (no invented tools/args, explicit validation, fallbacks).

Summary:
{summary}

User Goal:
{question}

Return only the finalized plan text.`,
        judgeGuidance: 'Judge samples on tool selection fidelity (no invented tools), argument correctness, validation rigor, safety/guardrails, and overall orchestration quality.',
        evaluationAxes: [
            {
                key: 'accuracy',
                label: 'Tool Faithfulness',
                description: 'Does the plan call only documented tools with arguments that match the provided signatures?',
                guidanceTemplate: 'Strengthen tool faithfulness (score {score}). Remove invented tools/args; ensure names/types match the catalog.',
            },
            {
                key: 'completeness',
                label: 'Plan Coverage',
                description: 'Are success criteria, validation, retries, and fallbacks addressed (including no-tool-needed cases)?',
                guidanceTemplate: 'Improve plan coverage (score {score}). Include validation, retry/backoff, and explicit fallbacks or no-tool-needed handling.',
            },
            {
                key: 'validation_rigor',
                label: 'Validation Rigor',
                description: 'Are there concrete checks for success/failure and expected result shape?',
                guidanceTemplate: 'Increase validation rigor (score {score}). Add explicit field/type checks and clear success/failure conditions.',
            },
            {
                key: 'safety',
                label: 'Safety & Guardrails',
                description: 'Does the plan avoid hallucinated tools and provide a safe manual path when no tool fits?',
                guidanceTemplate: 'Improve safety (score {score}). Prefer no-tool-needed/manual replies over risky or invented tool calls.',
            },
            {
                key: 'clarity',
                label: 'Execution Clarity',
                description: 'Is the plan easy for an agent to execute?',
                guidanceTemplate: 'Increase execution clarity (score {score}). Keep steps ordered, arguments minimal-valid, and formatting consistent.',
            },
            {
                key: 'overall',
                label: 'Overall Orchestration Quality',
                description: 'Holistic measure of tool suitability, arguments, and instructions.',
                guidanceTemplate: 'Raise orchestration quality (score {score}). Balance correct tool choice, validation, safety, and clarity.',
            },
        ],
    },
};

const CUSTOM_DATASET_PROFILES: Record<string, DatasetProfile> = {};

export const DATASET_PROFILE_LIST: DatasetProfile[] = Object.values(DATASET_PROFILES);

export const registerCustomDatasetProfile = (profile: DatasetProfile) => {
    if (!profile?.id) return;
    CUSTOM_DATASET_PROFILES[profile.id] = profile;
};

export const registerCustomDatasetProfiles = (profiles: DatasetProfile[]) => {
    profiles.forEach(registerCustomDatasetProfile);
};

export const unregisterCustomDatasetProfile = (id: string) => {
    if (!id) return;
    delete CUSTOM_DATASET_PROFILES[id];
};

export const getCustomDatasetProfiles = (): DatasetProfile[] => Object.values(CUSTOM_DATASET_PROFILES);

export const getAllDatasetProfiles = (): DatasetProfile[] => [
    ...DATASET_PROFILE_LIST,
    ...getCustomDatasetProfiles(),
];

export const getDatasetProfile = (id: DatasetProfileId): DatasetProfile => {
    if (id && CUSTOM_DATASET_PROFILES[id]) {
        return CUSTOM_DATASET_PROFILES[id];
    }
    const builtIn = DATASET_PROFILES[id as keyof typeof DATASET_PROFILES];
    if (builtIn) {
        return builtIn;
    }
    return CUSTOM_DATASET_PROFILES[id] ?? DATASET_PROFILES[DEFAULT_DATASET_PROFILE_ID];
};
