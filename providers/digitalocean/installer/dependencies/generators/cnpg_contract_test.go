// Harness injected only into a checksum-verified, temporary CNPG source tree.
package specs
import (
 "context"
 "encoding/json"
 "os"
 "testing"
 apiv1 "github.com/cloudnative-pg/cloudnative-pg/api/v1"
 "github.com/cloudnative-pg/cloudnative-pg/internal/configuration"
)
func TestInstallerPodContract(t *testing.T) {
 data,err:=os.ReadFile(os.Getenv("CONTRACT_CLUSTER"));if err!=nil {t.Fatal(err)}
 var c apiv1.Cluster;if err=json.Unmarshal(data,&c);err!=nil {t.Fatal(err)}
 c.Status.Image=c.Spec.ImageName
 configuration.Current.OperatorImageName=os.Getenv("CONTRACT_OPERATOR_IMAGE")
 pod,err:=NewInstance(context.Background(),c,1,true);if err!=nil {t.Fatal(err)}
 pod.APIVersion="v1";pod.Kind="Pod"
 data,err=json.Marshal(pod);if err!=nil {t.Fatal(err)}
 if err=os.WriteFile(os.Getenv("CONTRACT_BASE_POD"),data,0600);err!=nil {t.Fatal(err)}
}
