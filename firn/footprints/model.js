// Gross kWh of gas, vehicle-km (car) and passenger-km (bus).
// DESNZ 2025 flat file, paired total CO2e and CO2-only rows.
const direct = {
  car: [0.16272, 0.16204], // 4_301_3070_4_{1,2}
  bus: [0.10385, 0.10311], // 25_314_3145_11_{1,2}
  gas: [0.18296, 0.18259] // 1_100_1004_6_{1,2}
};
// Life-cycle kg CO2e per kg of product, Poore & Nemecek (2018).
const food = {chicken:9.87, tofu:3.16, beef:99.48};
export const people = [
  {name:'Nora',job:'Library assistant',hours:'08:00 – 17:00',km:6,gas:70,travel:'bus',meal:'chicken',
   intro:'A bus stops outside her flat every ten minutes. She has to collect her son by six.'},
  {name:'Sam',job:'Hospital porter',hours:'14:00 – 22:30',km:12,gas:100,travel:'car',meal:'beef',
   intro:'His shift ends at 22:30. The last bus home leaves the hospital at 21:40.'}
];
export function initial(person){
  return {travel:person.travel, gas:person.gas, meal:person.meal, late:false, repair:false};
}
export function available(p,s,travel){
  if(travel==='bus')return p===people[0]||s.late;
  if(travel==='cycle')return p===people[0];
  if(travel==='share')return p===people[1];
  return travel==='car';
}
export function change(p,s,action,value){
  const next={...s,[action]:value};
  if(!available(p,next,next.travel)){
    if(action==='late')next.travel='car';
    else return s;
  }
  if(action==='repair'&&!value&&s.gas===70)next.gas=p.gas;
  if(p===people[1]&&!next.repair&&next.gas!==p.gas)return s;
  return next;
}
export function estimate(p,s){
  const vehicle=s.travel==='share'?'car':s.travel;
  const distance=p.km*2*5/(s.travel==='share'?2:1);
  const ride=direct[vehicle]||[0,0];
  const travel=distance*ride[0];
  const heat=s.gas*direct.gas[0];
  const meals=3*0.100*food[s.meal];
  return {travel,heat,meals,total:travel+heat+meals, directCO2:distance*ride[1]+s.gas*direct.gas[1]};
}
// 2024 consumption_co2_per_capita, OWID / Global Carbon Budget, t CO2.
export const countries = {
  'United States':15.768,Switzerland:13.071,Japan:9.318,China:7.675,
  France:5.991,World:4.735,Brazil:2.257,India:1.833
};
// Same mass units for input and output. Only fossil / industrial CO2 qualifies.
export function ice(co2){
  if(!Number.isFinite(co2)||co2<0) throw new RangeError('Supply a non-negative CO₂ mass');
  return {low:co2*5.5,central:co2*14.8,high:co2*19.8};
}
