// SLOGAN X Rover - HC-05 (TXD -> D2) 9600
#include <SoftwareSerial.h>
#include <Servo.h>
#include <EEPROM.h>

SoftwareSerial bt(2, 3);
Servo servo;

const int ENA=5, IN1=7, IN2=8;      // موتور A
const int ENB=6, IN3=9, IN4=12;     // موتور B
const int TRIG=4, ECHO=10, SERVO_PIN=A3, BUZZ=11, HORN=A2;
const int IR[3] = {A0, A5, A1};     // شمال، وسط، يمين

// ================= إعدادات المسابقة (عدّل هنا) =================
const bool SWAP_SIDES = false;      // LEFT بيلف يمين؟ true
const bool SERVO_REVERSED = false;  // السيرفو بيبص عكس؟ true
const bool BLACK_IS_HIGH = true;

// المتاهة
const int TURN_MS = 370;             // زمن لفة 90 (التطبيق بيغيره بـ MAZE TURN)
const int TURN_PWM = 150;           // قوة اللفة
const int STOP_CM = 18;             // يقف ويبص عند المسافة دي
const int BACK_PWM = 130;           // رجوع صغير قبل اللفة: القوة
const int BACK_MS = 180;            //                     الزمن
const int LOOK_LEFT = 170;          // زاوية البص شمال
const int LOOK_RIGHT = 10;          // زاوية البص يمين

// الفتحات الجانبية
const bool LEFT_FIRST = true;       // أولوية الشمال. false = اليمين
const int OPEN_CM = 35;             // الجنب أبعد من كده = فتحة
const int NEAR_CM = 7;              // قرب من حيطة الجنب = يعدل نفسه
const int PEEK_MS = 500;            // يمشي قد إيه قبل ما يبص على الجنب
const int ENTER_MS = 250;           // يقدم قد إيه قبل ما يلف في الفتحة
const int AFTER_TURN_MS = 600;      // يدخل قد إيه بعد اللفة
const int NUDGE_MS = 80;            // تعديل الاتجاه
const int LOOK_MS = 300;            // وقت حركة السيرفو
const int TURN_MIN_MS = 250;        // أول السلايدر
const int TURN_STEP_MS = 30;        // كل خطوة في السلايدر

// الخط
const int IR_DEFAULT[3] = {255, 255, 185};  // عتبات شمال، وسط، يمين
const bool USE_SAVED_CAL = true;    // false = تجاهل المعايرة واستخدم IR_DEFAULT
const int LINE_HARD_MIN = 140;      // أقل قوة للفة الحادة
const int LINE_BACK_PCT = 75;       // العجلة الداخلية ترجع بنسبة كام % في اللفة الحادة
const int LINE_SOFT_PCT = 33;       // العجلة الداخلية % في التصحيح الخفيف

// الثبات (من الكود القديم)
const int IR_MARGIN = 40;           // منطقة ثبات حساسات IR
const int RAMP_STEP = 20;           // تدريج الموتورات كل 10ms
const int RAMP_START = 60;          // أقل قوة يبدأ منها

// عام
const int START_PWM = 170;          // السرعة قبل ما التطبيق يتصل
const int ALARM_CM = 20;
const int BRAKE_CM = 10;            // فرملة MANUAL
const int FOLLOW_CM = 20;
const int FOLLOW_MAX_CM = 60;
// ===============================================================

int th[3];
int speedPwm = START_PWM;
unsigned long turnMs = TURN_MS;
unsigned long nextPeek = 0;
char mode='X', cmd='S';
bool sweep=false, alarmOn=true, horn=false;
int angle=90, distCm=999, sweepDir=15, lastSide=0;
unsigned long lastRx=0, lastPing=0, lastSweep=0;

void motor(int en, int a, int b, int v) {
  digitalWrite(a, v<0); digitalWrite(b, v>0);
  analogWrite(en, min(abs(v), 255));
}
int tgt[2]={0,0}, cur[2]={0,0};
unsigned long lastRamp=0;
void drive(int l, int r) {          // + قدام
  if (SWAP_SIDES) { int t=l; l=r; r=t; }
  tgt[0]=constrain(l,-255,255); tgt[1]=constrain(r,-255,255);
}
void updateMotors() {               // الوقوف والخط فوري، والباقي بالتدريج
  if (mode!='Z' && millis()-lastRamp < 10) return;
  lastRamp=millis();
  for (int i=0;i<2;i++) {
    int t=tgt[i], c=cur[i];
    if (t==0 || mode=='Z') c=t;
    else if (c!=0 && (c>0)!=(t>0)) c=0;      // عكس الاتجاه: يقف الأول
    else {
      int m=abs(c), goal=abs(t);
      m = (m==0) ? min(RAMP_START, goal) : (m<goal ? min(m+RAMP_STEP, goal) : goal);
      c = (t>0) ? m : -m;
    }
    cur[i]=c;
  }
  motor(ENA, IN1, IN2, cur[0]);
  motor(ENB, IN3, IN4, cur[1]);
}
void look(int a) {                  // 90 قدام، 170 شمال، 10 يمين
  angle = constrain(a, 10, 170);
  servo.write(SERVO_REVERSED ? 180-angle : angle);
}
int ping() {
  digitalWrite(TRIG, LOW); delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long e = pulseIn(ECHO, HIGH, 8000);
  return (e < 100) ? 999 : e/58;
}
int ping3() {
  int a=ping(); delay(12); int b=ping(); delay(12); int c=ping();
  return max(min(a,b), min(max(a,b),c));
}

void testTurn();
int hist[3]={999,999,999};
void resetPing() { hist[0]=hist[1]=hist[2]=999; }
int pingF() {                       // وسيط آخر 3 قراءات
  hist[0]=hist[1]; hist[1]=hist[2]; hist[2]=ping();
  return max(min(hist[0],hist[1]), min(max(hist[0],hist[1]),hist[2]));
}
bool irBlack[3]={false,false,false};
bool seesBlack(int i) {
  analogRead(IR[i]);
  int v=(analogRead(IR[i])+analogRead(IR[i]))/2;
  if (v > th[i]+IR_MARGIN) irBlack[i]=BLACK_IS_HIGH;
  else if (v < th[i]-IR_MARGIN) irBlack[i]=!BLACK_IS_HIGH;
  return irBlack[i];
}
void setMode(char m) {
  resetPing();
  nextPeek = millis()+PEEK_MS;
  mode=m; cmd='S'; drive(0,0); noTone(BUZZ); look(90); distCm=999;
}

void readBt() {
  updateMotors();                   // بيتنفذ حتى وإحنا مستنيين
  while (bt.available()) {
    char c = bt.read();
    lastRx = millis();
    if (c=='p') continue;           // نبضة التطبيق
    digitalWrite(13, !digitalRead(13));
    if (c>='0' && c<='9') speedPwm = (c=='0') ? 0 : 70 + (c-'0')*20;
    else if (c>='c' && c<='o') turnMs = TURN_MIN_MS + (c-'c')*TURN_STEP_MS;
    else if (strchr("XYZWU", c)) { if (c!=mode) setMode(c); }
    else if (strchr("FBLRS", c)) cmd=c;
    else if (c=='V') horn=true;
    else if (c=='v') horn=false;
    else if (c=='Q') sweep=true;
    else if (c=='q') { sweep=false; look(90); }
    else if (c=='A') alarmOn=true;
    else if (c=='a') alarmOn=false;
    else if (c=='G') { sweep=false; look(angle+20); }
    else if (c=='H') { sweep=false; look(90); }
    else if (c=='I') { sweep=false; look(angle-20); }
    else if (c=='J') calibrate();
    else if (c=='K') testTurn();
  }
}

// استنى من غير ما تفوّت أوامر. false = المود اتغير
bool waitMs(unsigned long ms) {
  char m=mode; unsigned long t=millis();
  while (millis()-t < ms) { readBt(); if (mode!=m) return false; }
  return true;
}

// ---------- معايرة IR: حط العربية على الخط ودوس CALIBRATE ----------
void calibrate() {
  static bool busy=false;
  if (busy) return;
  busy=true;
  setMode('X');
  int lo[3]={1023,1023,1023}, hi[3]={0,0,0};
  unsigned long t=millis();
  while (millis()-t < 2400 && mode=='X') {
    unsigned long e=millis()-t;
    int d = (e<600 || e>1800) ? 1 : -1;
    drive(-d*130, d*130);
    for (int i=0;i<3;i++) { int v=analogRead(IR[i]); lo[i]=min(lo[i],v); hi[i]=max(hi[i],v); }
    readBt();
  }
  drive(0,0);
  bool ok=true;
  for (int i=0;i<3;i++) {
    if (hi[i]-lo[i] > 100) { th[i]=(hi[i]+lo[i])/2; EEPROM.put(i*2, th[i]); }
    else ok=false;
  }
  tone(BUZZ, ok?2000:300, ok?200:900);   // صوت عالي = نجحت، واطي = فشلت
  busy=false;
}

// ---------- الخط ----------
void lineFollow() {
  bool b[3];
  for (int i=0;i<3;i++) b[i] = seesBlack(i);
  int v=speedPwm;
  if (v==0) { drive(0,0); return; }
  int hard=max(v, LINE_HARD_MIN);
  if (b[0] && b[2]) drive(v, v);                        // تقاطع: كمل
  else if (b[0]) { lastSide=-1; if (b[1]) drive(v*LINE_SOFT_PCT/100, v); else drive(-hard*LINE_BACK_PCT/100, hard); }
  else if (b[2]) { lastSide=1;  if (b[1]) drive(v, v*LINE_SOFT_PCT/100); else drive(hard, -hard*LINE_BACK_PCT/100); }
  else if (b[1]) { lastSide=0; drive(v, v); }
  else if (lastSide<0) drive(-hard, hard);              // الخط ضاع: دوّر عليه
  else if (lastSide>0) drive(hard, -hard);
  else drive(v, v);
}

// ---------- المتاهة (قاعدة إيد واحدة على الحيطة) ----------
// side: 1 = شمال، -1 = يمين. بترجع -1 لو المود اتغير
int lookSide(int side) {
  look(side>0 ? LOOK_LEFT : LOOK_RIGHT); if (!waitMs(LOOK_MS)) return -1;
  int d=ping3();
  look(90); if (!waitMs(LOOK_MS)) return -1;
  return d;
}
bool spin(int side, unsigned long ms) {
  drive(-side*TURN_PWM, side*TURN_PWM);
  if (!waitMs(ms)) return false;
  drive(0,0); resetPing(); return waitMs(120);
}
bool forward(unsigned long ms) {          // يقدم ويقف لو قابل حيطة
  unsigned long t=millis();
  while (millis()-t < ms) {
    if (pingF()<=STOP_CM) break;
    drive(speedPwm, speedPwm);
    if (!waitMs(40)) return false;
  }
  drive(0,0); return true;
}
void testTurn() { setMode('X'); spin(1, turnMs); }

void maze() {
  if (millis()-lastPing < 40) return;
  lastPing=millis();
  if (speedPwm==0) { drive(0,0); return; }
  int first = LEFT_FIRST ? 1 : -1;
  if (pingF() > STOP_CM) {
    drive(speedPwm, speedPwm);
    if (millis() < nextPeek) return;
    drive(0,0);
    int d=lookSide(first); if (d<0) return;
    if (d > OPEN_CM) {                    // فتحة جانبية: ادخلها
      if (!forward(ENTER_MS) || !spin(first, turnMs) || !forward(AFTER_TURN_MS)) return;
    } else if (d < NEAR_CM) {
      if (!spin(-first, NUDGE_MS)) return;
    }
  } else {                                // حيطة قدام
    drive(0,0);
    int d=lookSide(first); if (d<0) return;
    int side=first;
    bool dead=false;
    if (d <= STOP_CM) {
      int o=lookSide(-first); if (o<0) return;
      side=-first; dead = (o<=STOP_CM);
    }
    drive(-BACK_PWM,-BACK_PWM); if (!waitMs(BACK_MS)) return;
    if (!spin(side, dead ? turnMs*2 : turnMs) || !forward(AFTER_TURN_MS)) return;
  }
  nextPeek = millis()+PEEK_MS;
}

void manual() {
  int v=speedPwm;
  bool blocked = mode=='X' && distCm<=BRAKE_CM;
  if      (cmd=='F' && !blocked) drive(v,v);
  else if (cmd=='B') drive(-v,-v);
  else if (cmd=='L') drive(-v,v);
  else if (cmd=='R') drive(v,-v);
  else drive(0,0);
}

void follow() {
  int e = distCm - FOLLOW_CM;
  if (distCm>FOLLOW_MAX_CM || abs(e)<=4) drive(0,0);
  else { int v = (e>0) ? speedPwm : -speedPwm; drive(v,v); }
}

void setup() {
  const int out[] = {ENA,ENB,IN1,IN2,IN3,IN4,TRIG,BUZZ,HORN,13};
  for (int p : out) pinMode(p, OUTPUT);
  pinMode(ECHO, INPUT);
  for (int i=0;i<3;i++) { th[i]=IR_DEFAULT[i]; int v; EEPROM.get(i*2, v); if (USE_SAVED_CAL && v>20 && v<1000) th[i]=v; }
  servo.attach(SERVO_PIN); look(90);
  bt.begin(9600);
  tone(BUZZ, 1000, 200);
}

void loop() {
  readBt();
  if (millis()-lastRx > 1000) {     // الاتصال قطع
    horn=false;
    if (mode=='X' || mode=='U') cmd='S';
    if (mode=='W') setMode('X');
  }

  if (mode=='Z') lineFollow();
  else if (mode=='Y') maze();
  else {
    if (sweep && millis()-lastSweep > 100) {
      lastSweep=millis();
      int span = (mode=='U') ? 80 : 30;
      if (abs(angle+sweepDir-90) > span) sweepDir = -sweepDir;
      look(angle+sweepDir);
    }
    if (millis()-lastPing > 60) { lastPing=millis(); distCm = sweep ? ping() : pingF(); }
    if (mode=='W') follow(); else manual();
    // إنذار القرب (يتقفل من زرار ALARM)
    if (alarmOn && mode!='U' && distCm<=ALARM_CM && millis()%(60+distCm*8) < 40) tone(BUZZ, 1200, 30);
  }

  if (horn) digitalWrite(HORN, (micros()/250)&1);
  else digitalWrite(HORN, LOW);
}
