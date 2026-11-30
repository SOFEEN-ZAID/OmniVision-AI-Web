const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const results = document.getElementById("results");
const statusText = document.getElementById("status");

let stream = null;
let detector = null;
let hands = null;
let mode = "";
let generation = 0;
let busy = false;
let recognition = null;

let history = [];

try {
    history = JSON.parse(
        localStorage.getItem("omniHistory") || "[]"
    );
} catch {
    history = [];
}

function status(message) {
    statusText.textContent = message;
}

function show(message) {
    results.textContent = message;
    autoSpeak(message);
}

function saveHistory(message) {
    history.unshift({
        time: new Date().toLocaleString(),
        message: message
    });

    history = history.slice(0, 30);

    try {
        localStorage.setItem(
            "omniHistory", JSON.stringify(history)
        );
    } catch {}

    renderHistory();
}

function renderHistory() {
    const container = document.getElementById("history");
    container.replaceChildren();

    history.forEach(item => {
        const div = document.createElement("div");
        div.className = "history-item";
        div.textContent = item.time + " | " + item.message;
        container.appendChild(div);
    });
}

function clearHistory() {
    history = [];
    localStorage.removeItem("omniHistory");
    renderHistory();
}

function stopAnalysis() {
    generation++;
    mode = "";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
}

async function startCamera() {
    if (stream) return true;

    try {
        stream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: "environment",
                width: { ideal: 640 },
                height: { ideal: 480 }
            },
            audio: false
        });

        video.srcObject = stream;
        await video.play();

        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;

        status("Camera active");
        return true;

    } catch (error) {
        stopCamera();
        status("Camera unavailable: " + error.message);
        return false;
    }
}

function stopCamera() {
    stopAnalysis();

    if (stream) {
        stream.getTracks().forEach(track => track.stop());
        stream = null;
    }

    video.srcObject = null;

    if (recognition) {
        recognition.abort();
        recognition = null;
    }

    if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
    }
    status("Camera stopped");
}

async function startDetection() {
    if (busy) return;

    stopAnalysis();
    const current = generation;
    busy = true;

    try {
        if (!await startCamera()) return;
        if (current !== generation) return;

        status("Loading object detection model...");

        if (!detector) {
            detector = await cocoSsd.load();
        }

        if (current !== generation) return;

        mode = "objects";
        status("Object detection active");
        saveHistory("Object detection started");

        detectObjects(current);

    } catch (error) {
        status("Detection error: " + error.message);
    } finally {
        busy = false;
    }
}

async function detectObjects(current) {
    if (mode !== "objects" ||
        current !== generation || !stream) return;

    try {
        const predictions = await detector.detect(video);

        if (current !== generation) return;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        let output = [];

        predictions.forEach(p => {
            if (p.score < 0.5) return;

            const [x, y, w, h] = p.bbox;
            const confidence = Math.round(p.score * 100);
            const label = `${p.class}: ${confidence}%`;

            ctx.strokeStyle = "#00ff88";
            ctx.lineWidth = 3;
            ctx.strokeRect(x, y, w, h);

            ctx.fillStyle = "#00ff88";
            ctx.font = "16px Arial";
            ctx.fillText(label, x, Math.max(18, y - 5));

            output.push(label);
        });

        show(output.join("\n") || "No objects detected");

        setTimeout(() => detectObjects(current), 180);

    } catch (error) {
        status("Detection stopped: " + error.message);
        stopAnalysis();
    }
}

async function startHands() {
    if (busy) return;

    stopAnalysis();
    const current = generation;
    busy = true;

    try {
        if (!await startCamera()) return;
        if (current !== generation) return;

        status("Loading hand tracking model...");

        if (!hands) {
            hands = new Hands({
                locateFile: file =>
                    "https://cdn.jsdelivr.net/npm/@mediapipe/hands/" + file
            });

            hands.setOptions({
                maxNumHands: 2,
                modelComplexity: 0,
                minDetectionConfidence: 0.6,
                minTrackingConfidence: 0.6
            });
        }

        if (current !== generation) return;

        hands.onResults(data => {
            if (mode !== "hands" ||
                current !== generation) return;

            ctx.clearRect(0, 0, canvas.width, canvas.height);

            const detected = data.multiHandLandmarks || [];
            let output = [];

            detected.forEach((landmarks, i) => {
                const connections = [
                    [0, 1],
                    [1, 2],
                    [2, 3],
                    [3, 4],
                    [0, 5],
                    [5, 6],
                    [6, 7],
                    [7, 8],
                    [5, 9],
                    [9, 10],
                    [10, 11],
                    [11, 12],
                    [9, 13],
                    [13, 14],
                    [14, 15],
                    [15, 16],
                    [13, 17],
                    [17, 18],
                    [18, 19],
                    [19, 20],
                    [0, 17]
                ];

                ctx.strokeStyle = "#38bdf8";
                ctx.lineWidth = 3;

                connections.forEach(([a, b]) => {
                    ctx.beginPath();
                    ctx.moveTo(
                        landmarks[a].x * canvas.width,
                        landmarks[a].y * canvas.height
                    );
                    ctx.lineTo(
                        landmarks[b].x * canvas.width,
                        landmarks[b].y * canvas.height
                    );
                    ctx.stroke();
                });

                landmarks.forEach(point => {
                    ctx.beginPath();
                    ctx.arc(
                        point.x * canvas.width,
                        point.y * canvas.height,
                        4, 0, Math.PI * 2
                    );
                    ctx.fillStyle = "#00ff88";
                    ctx.fill();
                });

                const distance = (a, b) =>
                    Math.hypot(
                        landmarks[a].x - landmarks[b].x,
                        landmarks[a].y - landmarks[b].y
                    );

                const fingers = [
                    [8, 6],
                    [12, 10],
                    [16, 14],
                    [20, 18]
                ].map(([tip, joint]) =>
                    distance(tip, 0) > distance(joint, 0) * 1.2
                );

                let count = fingers.filter(Boolean).length;
                let gesture = "Unknown";

                if (count === 4) gesture = "Open Hand";
                else if (count === 0) gesture = "Closed Hand";
                else if (fingers[0] && count === 1)
                    gesture = "Pointing";
                else if (fingers[0] && fingers[1] && count === 2)
                    gesture = "Victory Sign";

                output.push(
                    `Hand ${i + 1}: ${gesture}\n21 landmarks detected`
                );
            });

            show(
                `Hands detected: ${detected.length}\n\n` +
                output.join("\n\n")
            );
        });

        mode = "hands";
        status("Hand tracking active");
        saveHistory("Hand tracking started");

        trackHands(current);

    } catch (error) {
        status("Hand tracking error: " + error.message);
    } finally {
        busy = false;
    }
}

async function trackHands(current) {
    if (mode !== "hands" ||
        current !== generation || !stream) return;

    try {
        await hands.send({ image: video });
        setTimeout(() => trackHands(current), 70);
    } catch (error) {
        status("Hand tracking stopped: " + error.message);
        stopAnalysis();
    }
}

async function readText() {
    if (busy) return;

    stopAnalysis();
    const current = generation;
    busy = true;

    try {
        if (!await startCamera()) return;
        if (current !== generation) return;

        status("Scanning text... Please wait");

        const snapshot = document.createElement("canvas");
        snapshot.width = video.videoWidth;
        snapshot.height = video.videoHeight;

        snapshot.getContext("2d").drawImage(video, 0, 0);

        const result = await Tesseract.recognize(
            snapshot,
            "eng"
        );

        if (current !== generation) return;

        const text = result.data.text.trim();

        show(text || "No readable text detected");
        status("OCR scan completed");

        // Do not automatically store scanned private text.
        saveHistory("OCR scan completed");

    } catch (error) {
        status("OCR error: " + error.message);
    } finally {
        busy = false;
    }
}

function speak(message) {
    if (!("speechSynthesis" in window)) {
        status("Speech playback is not supported");
        return;
    }

    window.speechSynthesis.cancel();

    const speech = new SpeechSynthesisUtterance(message);
    speech.lang = "en-US";
    window.speechSynthesis.speak(speech);
}

function speakResults() {
    speak(results.textContent);
}

function startVoice() {
    const SpeechRecognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        status("Voice recognition is unavailable in this browser");
        return;
    }

    if (recognition) return;

    if (!confirm(
            "Voice recognition may send audio to your browser provider. Continue?"
        )) return;

    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = false;

    recognition.onstart = () => status("Listening...");

    recognition.onresult = event => {
        const command =
            event.results[0][0].transcript.toLowerCase();

        show("Voice command: " + command);

        if (command.includes("stop camera")) {
            stopCamera();
        } else if (command.includes("object")) {
            startDetection();
        } else if (command.includes("hand")) {
            startHands();
        } else if (command.includes("read") ||
            command.includes("scan")) {
            readText();
        } else if (command.includes("start camera")) {
            startCamera();
        } else {
            speak("Available commands are start camera, stop camera, object detection, hand tracking and scan text.");
        }
    };

    recognition.onerror = event => {
        status("Voice error: " + event.error);
    };

    recognition.onend = () => {
        recognition = null;
    };

    try {
        recognition.start();
    } catch (error) {
        recognition = null;
        status(error.message);
    }
}

window.addEventListener("pagehide", stopCamera);

renderHistory();

let autoSpeakEnabled = false;
let lastSpokenText = "";
let lastSpokenTime = 0;

function toggleAutoSpeak() {
    autoSpeakEnabled = !autoSpeakEnabled;

    const btn = document.getElementById("autoSpeakBtn");

    if (autoSpeakEnabled) {
        btn.textContent = "Disable Auto Speaking";
        btn.style.background = "#16a34a";
        lastSpokenText = "";
        lastSpokenTime = Date.now();

        speak("Automatic speaking enabled");
    } else {
        btn.textContent = "Enable Auto Speaking";
        btn.style.background = "#2563eb";
        window.speechSynthesis.cancel();
    }
}

function autoSpeak(message) {
    if (!autoSpeakEnabled) return;
    if (!message || !message.trim()) return;
    if (!("speechSynthesis" in window)) return;

    const now = Date.now();

    if (message === lastSpokenText) return;
    if (now - lastSpokenTime < 5000) return;
    if (window.speechSynthesis.speaking) return;

    lastSpokenText = message;
    lastSpokenTime = now;

    speak(message);
}