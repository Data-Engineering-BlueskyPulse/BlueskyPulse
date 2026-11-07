package vn.blueskypulse.backend.modules.br1.service;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.util.MultiValueMap;
import vn.blueskypulse.backend.common.exception.ApiException;
public record Br1Query(String kind,Instant from,Instant to,String bucket,String timezone,List<String> labels,int topN,String label,int offset,int limit) {
 public static ApiException invalid(String field){return new ApiException(400,"VALIDATION_ERROR","Tham số không hợp lệ.",Map.of(field,"Kiểm tra giá trị hoặc giới hạn cho phép."));}
 public static Br1Query parse(MultiValueMap<String,String> p,String endpoint) {
  var allowed=new HashSet<>(Set.of("kind"));
  if(!endpoint.equals("labels")) allowed.addAll(Set.of("from","to","bucket","timezone"));
  if(endpoint.equals("series")) allowed.add("labels");
  if(endpoint.equals("top")) allowed.add("top_n");
  if(endpoint.equals("evidence")) allowed.addAll(Set.of("label","offset","limit"));
  for(var key:p.keySet()) if(!allowed.contains(key)||(!key.equals("labels")&&p.get(key).size()!=1)) throw invalid(key);
  String kind=p.getFirst("kind");if(!Set.of("topic","hashtag").contains(kind==null?"":kind)) throw invalid("kind");
  if(endpoint.equals("labels")) return new Br1Query(kind,null,null,null,null,List.of(),0,null,0,20);
  Instant from=time(p.getFirst("from"),"from"),to=time(p.getFirst("to"),"to");
  if(!from.isBefore(to)||Duration.between(from,to).compareTo(Duration.ofDays(7))>0) throw invalid("to");
  String bucket=p.getFirst("bucket");if(!Set.of("minute","hour").contains(bucket==null?"":bucket)) throw invalid("bucket");
  String timezone=p.getFirst("timezone");if(timezone==null)timezone="Asia/Ho_Chi_Minh";
  try {if(!ZoneId.getAvailableZoneIds().contains(timezone)||timezone.startsWith("SystemV/"))throw invalid("timezone");ZoneId.of(timezone);}catch(DateTimeException e){throw invalid("timezone");}
  var labels=List.copyOf(p.getOrDefault("labels",List.of()));
  if(endpoint.equals("series")&&(labels.isEmpty()||labels.size()>5||new HashSet<>(labels).size()!=labels.size())) throw invalid("labels");
  long seconds=bucket.equals("hour")?3600:60;
  long points=(to.getEpochSecond()-Math.floorDiv(from.getEpochSecond(),seconds)*seconds+seconds-1)/seconds;
  if(endpoint.equals("series")&&points*Math.max(labels.size(),1)>10000) throw new ApiException(400,"TOO_MANY_POINTS","Giảm cửa sổ hoặc chọn bucket giờ.");
  int top=endpoint.equals("top")?number(p,"top_n",null):10;
  if(!Set.of(5,10,20).contains(top))throw invalid("top_n");
  int offset=number(p,"offset",0),limit=number(p,"limit",20);
  if(offset<0||offset>10000)throw invalid("offset");if(!Set.of(20,50).contains(limit))throw invalid("limit");
  String label=p.getFirst("label");if(endpoint.equals("evidence")&&(label==null||label.isBlank()))throw invalid("label");
  return new Br1Query(kind,from,to,bucket,timezone,labels,top,label,offset,limit);
 }
 private static Instant time(String value,String field){
  try {
   if(value==null||!value.matches("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,6})?Z"))throw invalid(field);
   Instant t=Instant.parse(value);if(!t.equals(t.truncatedTo(ChronoUnit.MINUTES)))throw invalid(field);return t;
  }catch(DateTimeException e){throw invalid(field);}
 }
 private static int number(MultiValueMap<String,String> p,String field,Integer fallback){
  String value=p.getFirst(field);if(value==null){if(fallback!=null)return fallback;throw invalid(field);}
  try{return Integer.parseInt(value);}catch(NumberFormatException e){throw invalid(field);}
 }
}