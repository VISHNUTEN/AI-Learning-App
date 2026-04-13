const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const axios = require("axios");

dotenv.config();

const app = express();
const PORT = 5000;
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";

app.use(cors());
app.use(express.json());

const FALLBACK_LESSONS = {
  photosynthesis: {
    title: "Photosynthesis basics",
    explanation:
      "Photosynthesis is the way green plants make food. They use sunlight as energy to turn water and carbon dioxide into glucose, which is sugar they can use, and oxygen, which is released into the air.",
    keyPoints: [
      "Plants use sunlight as the energy source for photosynthesis.",
      "Water and carbon dioxide are the main inputs in the process.",
      "Glucose is made for food, and oxygen is released as a by-product.",
    ],
    questions: [
      {
        question: "Why do plants need sunlight during photosynthesis?",
        answerGuide:
          "Sunlight provides the energy that lets the plant change water and carbon dioxide into glucose.",
      },
      {
        question: "What are the two main things a plant makes through photosynthesis?",
        answerGuide:
          "The plant makes glucose for food and oxygen that is released into the air.",
      },
    ],
  },
  arrays: {
    title: "Arrays in programming",
    explanation:
      "An array is an ordered collection of values stored under one variable name. It helps you keep related items together and access each item by its position, usually called an index.",
    keyPoints: [
      "Arrays store multiple related values in one place.",
      "Each value has a position called an index.",
      "Arrays are useful when you need to loop through or update groups of items.",
    ],
    questions: [
      {
        question: "What problem does an array solve for a programmer?",
        answerGuide:
          "It lets a programmer store and manage multiple related values under one variable instead of many separate variables.",
      },
      {
        question: "What does an index mean in an array?",
        answerGuide:
          "An index is the position of an item in the array, which helps you read or update that specific value.",
      },
    ],
  },
  "water cycle": {
    title: "The water cycle",
    explanation:
      "The water cycle describes how water keeps moving around Earth. Heat from the sun causes evaporation, water vapor cools into clouds during condensation, and then water returns as precipitation like rain. It collects again in rivers, lakes, and oceans.",
    keyPoints: [
      "Evaporation turns liquid water into water vapor.",
      "Condensation forms clouds when water vapor cools.",
      "Precipitation returns water to Earth, where it collects and the cycle repeats.",
    ],
    questions: [
      {
        question: "What happens during evaporation in the water cycle?",
        answerGuide:
          "Liquid water is heated by the sun and changes into water vapor that rises into the air.",
      },
      {
        question: "How does water get back to Earth from clouds?",
        answerGuide:
          "It returns through precipitation such as rain, snow, or hail.",
      },
    ],
  },
};

function normalizeTopic(topic = "") {
  return topic.trim().toLowerCase();
}

function buildFallbackLesson(topic) {
  const normalizedTopic = normalizeTopic(topic);
  const knownLesson = FALLBACK_LESSONS[normalizedTopic];

  if (knownLesson) {
    return knownLesson;
  }

  const displayTopic = topic.trim();

  return {
    title: `${displayTopic} starter lesson`,
    explanation: `${displayTopic} can be understood by first learning what it is, why it matters, and how it works in a simple example. Focus on the main idea, the key parts involved, and one real-world use so the concept feels concrete instead of abstract.`,
    keyPoints: [
      `Define ${displayTopic} in one or two plain-language sentences.`,
      `Identify the most important parts or steps involved in ${displayTopic}.`,
      `Connect ${displayTopic} to a simple real-world example or use case.`,
    ],
    questions: [
      {
        question: `In your own words, what is ${displayTopic}?`,
        answerGuide: `A strong answer gives a simple definition of ${displayTopic} and explains its main purpose clearly.`,
      },
      {
        question: `Why does ${displayTopic} matter or where is it used?`,
        answerGuide: `A strong answer explains why ${displayTopic} is useful and gives a practical example of when it matters.`,
      },
    ],
  };
}

function parseJsonContent(content) {
  const fencedMatch = content.match(/```json\s*([\s\S]*?)```/i);
  const jsonText = fencedMatch ? fencedMatch[1] : content;
  return JSON.parse(jsonText);
}

async function createLessonWithOpenAI(topic) {
  const prompt = `
Create a short learning session for the topic "${topic}".
Return JSON only with this exact shape:
{
  "title": "short title",
  "explanation": "one short paragraph in simple language",
  "keyPoints": ["point 1", "point 2", "point 3"],
  "questions": [
    {
      "question": "question text",
      "answerGuide": "what a good answer should mention"
    },
    {
      "question": "question text",
      "answerGuide": "what a good answer should mention"
    }
  ]
}

Rules:
- Make it beginner friendly.
- Keep exactly 3 key points.
- Keep exactly 2 open-ended questions.
- The answerGuide should be concise and specific.
`;

  const response = await axios.post(
    OPENAI_API_URL,
    {
      model: "gpt-4o-mini",
      temperature: 0.7,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
    }
  );

  const content = response.data.choices?.[0]?.message?.content;
  return parseJsonContent(content);
}

function buildHeuristicFeedback(answer, referenceAnswer) {
  const cleanAnswer = answer.toLowerCase();
  const keywords = referenceAnswer
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((word) => word.length > 4);

  const uniqueKeywords = [...new Set(keywords)];
  const hits = uniqueKeywords.filter((word) => cleanAnswer.includes(word));
  const coverage = uniqueKeywords.length
    ? hits.length / uniqueKeywords.length
    : 0.5;
  const score = Math.max(4, Math.min(10, Math.round(coverage * 10)));

  let verdict = "Keep going";
  if (score >= 8) {
    verdict = "Strong answer";
  } else if (score >= 6) {
    verdict = "Good start";
  }

  const feedback =
    score >= 8
      ? "You covered the main idea well. Tighten the wording and you are in great shape."
      : score >= 6
      ? "You have the core idea. Add one or two more specific details to make the answer stronger."
      : "You are on the right track, but the answer needs more of the key ideas from the lesson.";

  return {
    score,
    verdict,
    feedback,
    idealAnswer: referenceAnswer,
  };
}

async function createFeedbackWithOpenAI(topic, question, answer, referenceAnswer) {
  const prompt = `
You are grading a learner's answer about "${topic}".
Question: ${question}
Learner answer: ${answer}
Reference answer: ${referenceAnswer}

Return JSON only in this exact shape:
{
  "score": 8,
  "verdict": "Strong answer",
  "feedback": "two to three sentences of helpful coaching",
  "idealAnswer": "one concise model answer"
}

Rules:
- Score must be an integer from 1 to 10.
- Keep the tone encouraging and direct.
- Mention what was correct and what is missing.
- The idealAnswer should be beginner friendly.
`;

  const response = await axios.post(
    OPENAI_API_URL,
    {
      model: "gpt-4o-mini",
      temperature: 0.4,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
    }
  );

  const content = response.data.choices?.[0]?.message?.content;
  return parseJsonContent(content);
}

app.post("/learn", async (req, res) => {
  const topic = req.body?.topic?.trim();

  if (!topic) {
    return res.status(400).json({ error: "Topic is required." });
  }

  try {
    const lesson = process.env.OPENAI_API_KEY
      ? await createLessonWithOpenAI(topic)
      : buildFallbackLesson(topic);

    return res.json(lesson);
  } catch (error) {
    return res.json(buildFallbackLesson(topic));
  }
});

app.post("/feedback", async (req, res) => {
  const topic = req.body?.topic?.trim();
  const question = req.body?.question?.trim();
  const answer = req.body?.answer?.trim();
  const referenceAnswer = req.body?.referenceAnswer?.trim();

  if (!topic || !question || !answer || !referenceAnswer) {
    return res.status(400).json({
      error: "Topic, question, answer, and referenceAnswer are required.",
    });
  }

  try {
    const feedback = process.env.OPENAI_API_KEY
      ? await createFeedbackWithOpenAI(
          topic,
          question,
          answer,
          referenceAnswer
        )
      : buildHeuristicFeedback(answer, referenceAnswer);

    return res.json(feedback);
  } catch (error) {
    return res.json(buildHeuristicFeedback(answer, referenceAnswer));
  }
});

app.listen(PORT, () => {
  console.log(`Server running on ${PORT}`);
});
