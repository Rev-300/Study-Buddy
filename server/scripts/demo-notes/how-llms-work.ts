// Demo note 1 (becomes a 5-page PDF). Original text written for Study Buddy's demo course.
// One string per PDF page. Plain ASCII only (the simple PDF builder uses a basic font).
export const howLlmsWork: string[] = [
  `Lecture 1: How Large Language Models Work

What is a language model?
A language model is a program that predicts the next piece of text. Given the words so far, it
assigns a probability to every possible next token and picks one. Repeating this step, one token
at a time, produces whole sentences, answers and essays. A large language model (LLM) is a
language model with billions of parameters, trained on a very large amount of text.

Tokens
Models do not read letters or whole words. Text is first split into tokens: common words are a
single token, while rare words are split into several pieces. As a rule of thumb, one token is
about three quarters of an English word, so 1,000 tokens is roughly 750 words. Speed is measured
in tokens per second, and limits such as the context window are counted in tokens.

Parameters
The parameters (or weights) are the numbers the model learned during training. A "9B" model has
about 9 billion parameters. More parameters usually means the model knows more and reasons
better, but it also needs more memory and runs more slowly.`,

  `Training in three stages

1. Pre-training
The model reads a huge collection of text and learns to predict the next token. This is where it
picks up grammar, facts and patterns of reasoning. Pre-training is by far the most expensive
stage and needs large clusters of GPUs for weeks.

2. Fine-tuning
The pre-trained model is trained further on examples of the behaviour we want, such as following
instructions or answering questions politely. Fine-tuning changes the weights, but it uses far
less data than pre-training.

3. Alignment with human feedback
People rank several answers to the same prompt. The model is then trained to prefer the kind of
answers people ranked highly. This is often called reinforcement learning from human feedback
(RLHF). It makes the model more helpful and more careful, but it does not give it new knowledge.

Key idea: after training, the weights are fixed. The model does not learn from your
conversation. Anything it should know at answer time has to be put into the prompt.`,

  `The context window

The context window is the amount of text the model can look at in one request, measured in
tokens. It includes the instructions, the conversation so far, any documents pasted in, and the
answer being written. Text outside the window is simply not seen.

Because of the window, applications choose carefully what to send. A study app cannot send a
whole textbook with every question, so it selects the few passages that matter (see Lecture 2 on
retrieval). Longer prompts also make every answer slower, because the model has to process all
of them before writing the first token.

Temperature
Temperature controls how random the choice of the next token is. At temperature 0 the model
almost always picks the most likely token, which gives focused and repeatable answers. Higher
temperatures (around 0.7 to 1.0) give more varied and creative text, but also more mistakes.
Tasks that need exact output, such as writing JSON for a quiz, use a low temperature.`,

  `Hallucinations

A hallucination is a confident answer that is false. It happens because the model is trained
to produce likely-sounding text, not to check facts. When it does not know something, the most
likely continuation can still be a fluent, specific and wrong answer, such as an invented
citation or a made-up date.

Ways to reduce hallucinations
- Give the model the source text in the prompt and tell it to answer only from that text.
- Ask it to cite where each claim came from, so a reader can check.
- Tell it what to say when the sources do not contain the answer, for example
  "Your notes don't cover that."
- Use a low temperature for factual tasks.
- Check structured output (like quiz JSON) with code before trusting it.

Reasoning ("thinking") models
Some models write out their reasoning before the final answer. This can improve hard problems,
but it costs many extra tokens and time. For short, source-based answers the thinking step can
be switched off to keep responses fast.`,

  `Summary of Lecture 1

- An LLM predicts the next token, one at a time.
- A token is about three quarters of a word; speed and limits are counted in tokens.
- Parameters are the learned weights; more parameters means more capability and more memory.
- Training has three stages: pre-training, fine-tuning, and alignment with human feedback.
- After training the weights are fixed; new knowledge must come through the prompt.
- The context window limits how much text the model sees in one request.
- Temperature trades focus for variety; use low values for exact tasks.
- Hallucinations are fluent but false answers; grounding in sources and citations reduces them.

Review questions
1. Why can't a chatbot remember a fact you told it in yesterday's conversation?
2. Roughly how many words fit in a 4,000-token context window?
3. Which training stage teaches a model to follow instructions?
4. Give two ways an application can reduce hallucinations.`,
];
