const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('  function classifyVehicleEvent(');
const end=html.indexOf('  function toast(',start);
assert.ok(start>=0&&end>start);
const sandbox={};
vm.runInNewContext(html.slice(start,end),sandbox);
const classify=sandbox.classifyVehicleEvent;
for(const [description,expected] of [
 ['Не удалось поставить на охрану','critical'],
 ['Неудачная попытка постановки на охрану','critical'],
 ['Двигатель не запустился','critical'],
 ['Автозапуск не состоялся','critical'],
 ['Ошибка запуска двигателя','critical'],
 ['Запуск двигателя запрещён','critical'],
 ['Постановка на охрану не выполнена','critical'],
 ['Двигатель не запущен','critical'],
 ['Тревога: открыта дверь','alarm'],
 ['Сильный удар','alarm'],
 ['Срабатывание датчика наклона','alarm'],
 ['Открытие двери под охраной','alarm'],
 ['Слабый удар','warning'],
 ['Предупреждение: слабый удар','warning'],
 ['Ошибка связи','warning'],
 ['Открыта дверь','access'],
 ['Капот закрыт','access'],
 ['Двигатель запущен','engine'],
 ['Двигатель выключен','engine'],
 ['Поставлен под охрану','security'],
 ['Снятие с охраны','security'],
 ['Тревога отменена','info'],
 ['Событие StarLine №1','info']
])assert.equal(classify(description),expected,description);
assert.notEqual(sandbox.eventIcon('critical'),sandbox.eventIcon('alarm'));
assert.notEqual(sandbox.eventIcon('security','Снят с охраны'),sandbox.eventIcon('security','Поставлен под охрану'));
console.log('PASS: event classification and distinct critical, alarm, warning and normal icons');
