# Lecture 3: Running Open Models Locally

## Open models
An open model is one whose weights can be downloaded and run on your own computer, such as the
Qwen, Llama or Mistral families. Running locally means no internet connection, no usage fees and
no data leaving the machine, which matters for private documents. The trade-off is that a home
computer can only run smaller models than a data centre.

## Memory: why model size matters
Every parameter has to be loaded into memory while the model runs. Stored at full 16-bit
precision, each parameter takes 2 bytes, so a 9-billion-parameter model needs about 18 GB just
for its weights. For the fastest results the whole model should fit in the graphics card's
memory (VRAM). If it does not fit, part of it runs on the CPU and generation becomes much slower.

## Quantization
Quantization stores each weight with fewer bits, for example 4 bits instead of 16. This shrinks
the model to roughly a quarter of its size with only a small loss in quality. A common format is
GGUF with a setting such as Q4_K_M, a mixed 4-bit scheme. With 4-bit quantization a 9B model
needs about 5 to 6 GB and fits on an 8 GB graphics card, while a 27B model needs about 16 to
18 GB and does not.

## Speed: tokens per second
Local speed is measured in tokens generated per second. For reading along comfortably, about
10 tokens per second or more feels smooth. Speed depends mostly on whether the model fits in
VRAM: a model that spills over into system memory can be several times slower.

## Case study: Study Buddy's hardware
Study Buddy runs on a desktop with an AMD Ryzen 5 7600 processor, a Radeon RX 6600 graphics card
with 8 GB of VRAM, and 32 GB of system memory.
- A 27B model (4-bit) did not fit in VRAM and ran at about 2 to 3 tokens per second, so a single
  answer could take more than a minute. Too slow for a live demo.
- A 9B model (4-bit, about 6.5 GB) fits in VRAM and runs at about 9 tokens per second, with the
  first word appearing in under half a second.
- Writing a quiz is slower than chatting, because every question is long structured JSON: about
  15 to 35 seconds per question on the 9B model.

## Thinking modes
Some models, including recent Qwen models, can "think" before answering by writing out hidden
reasoning. Thinking improves hard problems but costs many extra tokens. Study Buddy switches it
off, because answers come from short note excerpts and speed matters more.

## Talking to a local model
Local model servers such as Bionic, LM Studio or Ollama offer an OpenAI-compatible API: the app
sends a list of messages to a local web address (for example http://127.0.0.1:1235/v1) and gets
the reply back, optionally streamed token by token. Because the API is a common standard, the
same code works with different local servers and models; switching models is a one-line
configuration change.

## Summary
- Open models run on your own computer: private, free to use, and offline.
- Memory is the limit: weights must fit in VRAM for good speed.
- Quantization to 4 bits makes a model about four times smaller with a small quality loss.
- On an 8 GB card, a 4-bit 9B model is a good fit; a 27B model is too slow.
- Local servers expose an OpenAI-compatible API, so apps can swap models easily.
